import { TYPES, uid, stamp, makeDemo, buildExport, validateImport, indexSnapshot, validateRelations } from './domain.mjs';
// Connexion partagée : une fermeture navigateur/versionchange invalide le cache.
const DB_NAME = 'memorez-v1';
let connection = null;
let opening = null;
function req(r) {
    return new Promise((resolve, reject) => {
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
    });
}
export async function db() {
    if (connection)
        return connection;
    if (!opening) {
        opening = new Promise((resolve, reject) => {
            const o = indexedDB.open(DB_NAME, 1);
            o.onupgradeneeded = () => {
                const d = o.result;
                const st = d.createObjectStore('records', { keyPath: 'key' });
                st.createIndex('scope', 'scope', { unique: false });
                d.createObjectStore('meta', { keyPath: 'key' });
            };
            o.onsuccess = () => {
                const d = o.result;
                d.onclose = () => {
                    if (connection === d)
                        connection = null;
                };
                d.onversionchange = () => {
                    if (connection === d)
                        connection = null;
                    d.close();
                };
                connection = d;
                resolve(d);
            };
            o.onerror = () => reject(o.error);
            o.onblocked = () => console.warn('MemorEZ : ouverture IndexedDB bloquée par un autre onglet.');
        }).finally(() => {
            opening = null;
        });
    }
    return opening;
}
async function transaction(stores, mode = 'readonly') {
    const d = await db();
    try {
        return d.transaction(stores, mode);
    }
    catch (error) {
        // Une référence peut être close-pending avant que `close` soit émis.
        if (error?.name !== 'InvalidStateError')
            throw error;
        if (connection === d)
            connection = null;
        d.close();
        return (await db()).transaction(stores, mode);
    }
}
function committed(t, enqueue) {
    return new Promise((resolve, reject) => {
        let result;
        t.oncomplete = () => resolve(result);
        t.onabort = () => reject(t.error || new Error('Transaction IndexedDB annulée.'));
        t.onerror = () => reject(t.error || new Error('Erreur IndexedDB.'));
        try {
            enqueue(t, value => {
                result = value;
            });
        }
        catch (error) {
            try {
                t.abort();
            }
            catch {
            }
            reject(error);
        }
    });
}
function recordFromChange(scope, old, ch) {
    const type = ch.type, id = ch.id || ch.value?.id;
    if (!TYPES.includes(type) || !id)
        throw Error('Enregistrement invalide');
    return { key: `${scope}|${type}|${id}`, scope, type, id, value: ch.value || old?.value || { id }, deleted: !!ch.deleted, revision: old?.revision ?? 0, dirty: true, modifiedAt: stamp(), editId: uid(), error: null, conflict: null, notice: ch.notice ?? old?.notice ?? null };
}
export async function records(scope) {
    const t = await transaction('records');
    return req(t.objectStore('records').index('scope').getAll(scope));
}
export async function getRecord(scope, type, id) {
    const t = await transaction('records');
    return req(t.objectStore('records').get(`${scope}|${type}|${id}`));
}
export async function batch(scope, changes) {
    if (!changes.length)
        return;
    const t = await transaction('records', 'readwrite');
    await committed(t, (tx) => {
        const st = tx.objectStore('records');
        for (const ch of changes) {
            const id = ch.id || ch.value?.id;
            const get = st.get(`${scope}|${ch.type}|${id}`);
            get.onsuccess = () => {
                try {
                    st.put(recordFromChange(scope, get.result, ch));
                }
                catch {
                    tx.abort();
                }
            };
        }
    });
}
export async function upsert(scope, type, value) {
    return batch(scope, [{ type, value }]);
}
export async function remove(scope, type, id) {
    return batch(scope, [{ type, id, deleted: true }]);
}
export async function setRecordDirect(record) {
    const t = await transaction('records', 'readwrite');
    await committed(t, tx => tx.objectStore('records').put(record));
}
export async function applyRemote(scope, items) {
    if (!items.length)
        return;
    const t = await transaction('records', 'readwrite');
    await committed(t, tx => {
        const st = tx.objectStore('records');
        for (const r of items) {
            const key = `${scope}|${r.entity_type}|${r.entity_id}`;
            const get = st.get(key);
            get.onsuccess = () => {
                const old = get.result;
                if (old?.dirty || (old && old.revision > r.version))
                    return;
                st.put({ key, scope, type: r.entity_type, id: r.entity_id, value: r.payload, revision: r.version, deleted: r.deleted, dirty: false, modifiedAt: r.updated_at, editId: null, error: null, conflict: null, notice: old?.notice ?? null });
            };
        }
    });
}
// Lecture + écriture dans une seule transaction pour éviter d'écraser une édition concurrente.
async function editRecord(scope, type, id, update) {
    const t = await transaction('records', 'readwrite');
    await committed(t, tx => {
        const st = tx.objectStore('records');
        const get = st.get(`${scope}|${type}|${id}`);
        get.onsuccess = () => {
            if (!get.result)
                return;
            const next = update(get.result);
            if (next)
                st.put(next);
        };
    });
}
export async function markSynced(scope, type, id, version, attemptEditId = null) {
    await editRecord(scope, type, id, r => ({ ...r, dirty: attemptEditId != null && r.editId !== attemptEditId, revision: version, conflict: null, error: null }));
}
export async function markIssue(scope, type, id, issue, server = null) {
    await editRecord(scope, type, id, r => ({ ...r, error: issue, conflict: server }));
}
export async function overwriteBase(scope, type, id, serverVersion) {
    await editRecord(scope, type, id, r => ({ ...r, revision: serverVersion, dirty: true, conflict: null, error: null }));
}
export async function acceptRemote(scope, type, id, remote) {
    await editRecord(scope, type, id, r => ({ ...r, value: remote.payload, revision: remote.version, deleted: remote.deleted, dirty: false, conflict: null, error: null }));
}
export async function meta(key, fallback = null) {
    const t = await transaction('meta');
    return (await req(t.objectStore('meta').get(key)))?.value ?? fallback;
}
export async function setMeta(key, value) {
    const t = await transaction('meta', 'readwrite');
    await committed(t, tx => tx.objectStore('meta').put({ key, value }));
}
export async function seedDemo() {
    const scope = 'demo';
    if (await meta('demo-seeded'))
        return;
    const seed = makeDemo();
    const changes = Object.entries(seed).flatMap(([type, items]) => items.map(value => ({ type, value })));
    await batch(scope, changes);
    await setMeta('demo-seeded', true);
    await setMeta(`${scope}:intervals`, [1, 3, 7, 30]);
}
export async function resetDemo() {
    const existing = await records('demo');
    const t = await transaction('records', 'readwrite');
    await committed(t, tx => {
        const st = tx.objectStore('records');
        for (const r of existing)
            st.delete(r.key);
    });
    await setMeta('demo-seeded', false);
    await seedDemo();
}
export async function exportScope(scope) {
    return buildExport(await records(scope));
}
export async function importScope(scope, data, replace = false) {
    const items = validateImport(data);
    const current = await records(scope);
    const merged = new Map((replace ? [] : current.filter(r => !r.deleted)).map(r => [`${r.type}:${r.id}`, { type: r.type, value: r.value, deleted: false }]));
    for (const r of items)
        merged.set(`${r.type}:${r.value.id}`, { type: r.type, value: r.value, deleted: false });
    validateRelations(indexSnapshot([...merged.values()]));
    const nextIds = new Set(items.map(r => `${r.type}:${r.value.id}`));
    const changes = items.map(r => ({ type: r.type, value: r.value }));
    if (replace)
        for (const r of current) {
            if (!r.deleted && !nextIds.has(`${r.type}:${r.id}`))
                changes.push({ type: r.type, id: r.id, deleted: true });
        }
    await batch(scope, changes);
}
export async function clearScope(scope) {
    const all = await records(scope);
    const t = await transaction('records', 'readwrite');
    await committed(t, tx => {
        const st = tx.objectStore('records');
        for (const r of all)
            st.delete(r.key);
    });
}
export async function pendingCount(scope) {
    return (await records(scope)).filter(r => r.dirty).length;
}
