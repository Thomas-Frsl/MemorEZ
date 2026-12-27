import test from 'node:test';
import assert from 'node:assert/strict';
// IndexedDB minimal en mémoire : vérifie le comportement de reconnexion et le commit.
const state = { records: new Map(), meta: new Map() };
let opens = 0;
const clone = value => value === undefined ? undefined : structuredClone(value);
function fakeDatabase() {
    let closed = false;
    const d = {
        createObjectStore(name) {
            return { createIndex() {
                } };
        },
        close() {
            closed = true;
        },
        transaction(name) {
            if (closed)
                throw new DOMException('The database connection is closing.', 'InvalidStateError');
            let active = 0, ended = false, aborted = false, scheduled = false;
            const data = state[name];
            const tx = {
                error: null, oncomplete: null, onerror: null, onabort: null,
                abort() {
                    if (aborted || ended)
                        return;
                    aborted = true;
                    queueMicrotask(() => tx.onabort?.());
                },
                objectStore() {
                    return {
                        get(key) {
                            return makeRequest(() => clone(data.get(key)));
                        },
                        getAll(scope) {
                            return makeRequest(() => clone([...data.values()].filter(r => r.scope === scope)));
                        },
                        put(item) {
                            return makeRequest(() => {
                                data.set(item.key, clone(item));
                                return item.key;
                            });
                        },
                        delete(key) {
                            return makeRequest(() => {
                                data.delete(key);
                                return undefined;
                            });
                        },
                        index() {
                            return { getAll(scope) {
                                    return makeRequest(() => clone([...data.values()].filter(r => r.scope === scope)));
                                } };
                        }
                    };
                }
            };
            function scheduleComplete() {
                if (scheduled || active !== 0)
                    return;
                scheduled = true;
                setImmediate(() => {
                    scheduled = false;
                    if (active === 0 && !aborted && !ended) {
                        ended = true;
                        tx.oncomplete?.();
                    }
                });
            }
            function makeRequest(action) {
                active++;
                const r = { result: undefined, error: null, onsuccess: null, onerror: null };
                queueMicrotask(() => {
                    if (aborted)
                        return;
                    try {
                        r.result = action();
                        r.onsuccess?.();
                    }
                    catch (error) {
                        r.error = error;
                        tx.error = error;
                        r.onerror?.();
                        tx.onerror?.();
                        tx.abort();
                    }
                    active--;
                    scheduleComplete();
                });
                return r;
            }
            return tx;
        }
    };
    return d;
}
globalThis.indexedDB = { open() {
        opens++;
        const request = { onsuccess: null, onerror: null, onupgradeneeded: null };
        queueMicrotask(() => {
            const d = fakeDatabase();
            request.result = d;
            if (opens === 1)
                request.onupgradeneeded?.();
            request.onsuccess?.();
        });
        return request;
    } };
const dbModule = await import('../src/db.mjs');
const syncModule = await import('../src/sync.mjs');
await test('Récupération IndexedDB sans perte et synchronisation simulée', async () => {
    const { db, records, getRecord, batch, markSynced, applyRemote, setMeta, meta } = dbModule;
    const scope = 'user:00000000-0000-4000-8000-000000000002';
    const subject = { id: '00000000-0000-4000-8000-000000000101', name: 'Mathématiques', color: '#4779d8' };
    await batch(scope, [{ type: 'subject', value: subject }]);
    assert.equal((await records(scope)).length, 1);
    const stale = await db();
    stale.close();
    assert.equal((await records(scope)).length, 1, 'Une connexion fermée doit être réouverte');
    assert.equal(opens, 2);
    await setMeta('test:checkpoint', 123);
    assert.equal(await meta('test:checkpoint'), 123, 'Le commit doit être terminé');
    const original = await getRecord(scope, 'subject', subject.id);
    await markSynced(scope, 'subject', subject.id, 1, original.editId);
    assert.equal((await getRecord(scope, 'subject', subject.id)).dirty, false);
    await batch(scope, [{ type: 'subject', value: { ...subject, name: 'Physique' } }]);
    const current = await getRecord(scope, 'subject', subject.id);
    await applyRemote(scope, [{ entity_type: 'subject', entity_id: subject.id, payload: subject, version: 2, deleted: false, updated_at: new Date().toISOString() }]);
    assert.equal((await getRecord(scope, 'subject', subject.id)).value.name, 'Physique', 'Un import distant ne doit pas écraser les changements locaux');
    await markSynced(scope, 'subject', subject.id, 3, original.editId);
    assert.equal((await getRecord(scope, 'subject', subject.id)).dirty, true, 'Une réponse obsolète ne doit pas annuler le dirty');
    await markSynced(scope, 'subject', subject.id, 3, current.editId);
    assert.equal((await getRecord(scope, 'subject', subject.id)).dirty, false);
    await applyRemote(scope, [{ entity_type: 'subject', entity_id: subject.id, payload: subject, version: 4, deleted: false, updated_at: new Date().toISOString() }]);
    assert.equal((await getRecord(scope, 'subject', subject.id)).value.name, 'Mathématiques');
    // Aucun appel distant réel. Authentification et RPC Supabase simulés.
    const storage = () => {
        const m = new Map();
        return { getItem: key => m.get(key) || null, setItem: (key, value) => m.set(key, String(value)), removeItem: key => m.delete(key) };
    };
    globalThis.localStorage = storage();
    globalThis.sessionStorage = storage();
    globalThis.window = { MEMOREZ_CONFIG: null };
    const server = new Map();
    globalThis.fetch = async (url, options = {}) => {
        const path = String(url), p = options.body ? JSON.parse(options.body) : null;
        let result;
        if (path.includes('memorez_apply_change')) {
            const key = `${p.p_type}|${p.p_id}`;
            const existing = server.get(key);
            const version = (existing?.version ?? 0) + 1;
            server.set(key, { entity_type: p.p_type, entity_id: p.p_id, payload: p.p_payload, version, deleted: p.p_deleted, updated_at: new Date().toISOString() });
            result = { status: 'ok', version };
        }
        else if (path.includes('memorez_records?'))
            result = [...server.values()];
        else
            throw Error(`Appel réseau inattendu : ${path}`);
        return { ok: true, status: 200, text: async () => JSON.stringify(result) };
    };
    await batch(scope, [{ type: 'subject', value: { ...subject, name: 'Géométrie' } }]);
    syncModule.saveBackend({ url: 'https://example.invalid', anonKey: 'public-test' });
    syncModule.setSession({ access_token: 'test', refresh_token: 'test', expires_at: Date.now() + 3600000, user: { id: scope.slice(5), email: '' } });
    const result = await syncModule.synchronize(scope);
    assert.equal(result.count, 1);
    assert.equal(result.remaining, 0);
    assert.ok(await meta(`${scope}:lastSync`));
    assert.equal((await getRecord(scope, 'subject', subject.id)).dirty, false);
});
