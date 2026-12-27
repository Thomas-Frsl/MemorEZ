import { SYNC_ORDER, TYPES, isUuid, taskConflicts, inDay } from './domain.mjs';
import { records, getRecord, applyRemote, markSynced, markIssue, overwriteBase, acceptRemote, batch, meta, setMeta, clearScope } from './db.mjs';
const STORE_KEY = 'memorez-backend';
const SESSION_KEY = 'memorez-session';
export function getBackend() {
    try {
        return JSON.parse(localStorage.getItem(STORE_KEY) || 'null') || window.MEMOREZ_CONFIG || { url: '', anonKey: '' };
    }
    catch {
        return { url: '', anonKey: '' };
    }
}
export function saveBackend(data) {
    const url = data.url.trim().replace(/\/+$/, '');
    if (url && !/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(url))
        throw Error('L’URL doit être une adresse HTTPS valide.');
    const anonKey = data.anonKey.trim();
    if (!url || !anonKey)
        throw Error('Renseigner l’URL et la clé publique Supabase.');
    localStorage.setItem(STORE_KEY, JSON.stringify({ url, anonKey }));
}
export function getSession() {
    try {
        return JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null');
    }
    catch {
        return null;
    }
}
export function setSession(s) {
    if (s)
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(s));
    else
        sessionStorage.removeItem(SESSION_KEY);
}
function config() {
    const c = getBackend();
    if (!c.url || !c.anonKey)
        throw Error('Configurer Supabase avant de se connecter.');
    return c;
}
export async function request(path, { method = 'GET', body = null, token = null } = {}) {
    const c = config();
    let response;
    try {
        response = await fetch(`${c.url}${path}`, { method, headers: { 'apikey': c.anonKey, 'Authorization': `Bearer ${token || c.anonKey}`, ...(body != null ? { 'Content-Type': 'application/json' } : {}) }, body: body == null ? undefined : JSON.stringify(body) });
    }
    catch {
        throw Error('Serveur inaccessible. Vérifiez votre connexion.');
    }
    const raw = await response.text();
    let result;
    try {
        result = raw ? JSON.parse(raw) : null;
    }
    catch {
        result = raw;
    }
    if (!response.ok)
        throw Error(result?.msg || result?.message || result?.error_description || result?.error || `Erreur serveur HTTP ${response.status}`);
    return result;
}
function sessionFromAuth(auth) {
    if (!auth?.access_token || !auth?.user?.id)
        return null;
    return { access_token: auth.access_token, refresh_token: auth.refresh_token, expires_at: Date.now() + (auth.expires_in || 3600) * 1000, user: { id: auth.user.id, email: auth.user.email || '' } };
}
export async function login(email, password) {
    const a = await request('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } });
    const s = sessionFromAuth(a);
    if (!s)
        throw Error('Session indisponible.');
    setSession(s);
    return s;
}
export async function register(email, password) {
    const a = await request('/auth/v1/signup', { method: 'POST', body: { email, password } });
    const s = sessionFromAuth(a);
    if (s)
        setSession(s);
    return !!s;
}
export function logout() {
    setSession(null);
}
export async function recoverPassword(email) {
    const redirectTo = new URL('./', window.location.href);
    const query = new URLSearchParams({ redirect_to: redirectTo.href });
    await request(`/auth/v1/recover?${query}`, { method: 'POST', body: { email } });
}
export async function updatePassword(accessToken, password) {
    await request('/auth/v1/user', { method: 'PUT', token: accessToken, body: { password } });
}
export async function validSession() {
    let s = getSession();
    if (!s)
        throw Error('Connectez-vous pour synchroniser.');
    if (Date.now() < s.expires_at - 60000)
        return s;
    const a = await request('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: s.refresh_token } });
    s = sessionFromAuth(a);
    if (!s)
        throw Error('Session expirée : reconnectez-vous.');
    setSession(s);
    return s;
}
function orderedDirty(items) {
    return items.filter(r => r.dirty).sort((a, b) => {
        if (a.deleted !== b.deleted)
            return a.deleted ? 1 : -1;
        const ai = SYNC_ORDER.indexOf(a.type), bi = SYNC_ORDER.indexOf(b.type);
        return a.deleted ? bi - ai : ai - bi;
    });
}
async function fetchRemote(token) {
    return await request('/rest/v1/memorez_records?select=entity_type,entity_id,payload,version,deleted,updated_at&order=updated_at.asc', { token });
}
async function push(scope, token, onProgress) {
    let count = 0, issues = 0;
    for (const item of orderedDirty(await records(scope)).filter(r => r.type !== 'task' && !r.deleted)) {
        if (item.conflict) {
            issues++;
            continue;
        }
        let result;
        try {
            result = await request('/rest/v1/rpc/memorez_apply_change', { method: 'POST', token, body: { p_type: item.type, p_id: item.id, p_payload: item.value, p_expected: item.revision || 0, p_deleted: item.deleted } });
        }
        catch (e) {
            throw Error(`Synchronisation interrompue : ${e.message}`);
        }
        if (result?.status === 'ok') {
            await markSynced(scope, item.type, item.id, result.version, item.editId);
            count++;
        }
        else {
            await markIssue(scope, item.type, item.id, result?.status === 'version_conflict' ? 'Conflit de version' : result?.message || 'Modification refusée', result?.remote || null);
            issues++;
        }
        onProgress?.({ count, issues });
    }
    const taskItems = orderedDirty(await records(scope)).filter(r => r.type === 'task' && !r.conflict);
    if (taskItems.length) {
        const sendTaskBatch = async (items) => request('/rest/v1/rpc/memorez_apply_task_batch', { method: 'POST', token, body: { p_changes: items.map(r => ({ id: r.id, payload: r.value, expected: r.revision || 0, deleted: r.deleted })) } });
        let effective = taskItems;
        let response = await sendTaskBatch(taskItems);
        if (response?.status === 'overlap') {
            const remote = await fetchRemote(token);
            const dirtyIds = new Set(taskItems.map(x => x.id));
            const external = remote.filter(x => x.entity_type === 'task' && !x.deleted && !dirtyIds.has(x.entity_id)).map(x => x.payload);
            const corrected = [];
            for (const r of taskItems) {
                if (!r.deleted && r.value.start != null && taskConflicts(external, r.value.day, r.value.start, r.value.duration).length) {
                    const value = { ...r.value, start: null };
                    await batch(scope, [{ type: 'task', value, notice: 'Conflit horaire sur un autre appareil : tâche conservée, sans horaire.' }]);
                    corrected.push(await getRecord(scope, 'task', r.id));
                }
                else
                    corrected.push(r);
            }
            effective = corrected;
            response = await sendTaskBatch(corrected);
        }
        if (response?.status === 'ok') {
            for (const result of response.versions) {
                await markSynced(scope, 'task', result.id, result.version, effective.find(r => r.id === result.id)?.editId);
                count++;
            }
        }
        else if (response?.status === 'version_conflict' && response.message) {
            for (const r of taskItems.filter(r => r.id === response.message)) {
                await markIssue(scope, 'task', r.id, 'Conflit de version', response.remote);
                issues++;
            }
            for (const r of taskItems.filter(r => r.id !== response.message)) {
                await markIssue(scope, 'task', r.id, 'Lot bloqué par un conflit sur une autre tâche');
                issues++;
            }
        }
        else {
            for (const r of taskItems) {
                await markIssue(scope, 'task', r.id, response?.message || 'Lot de tâches refusé', response?.remote);
                issues++;
            }
        }
    }
    // Les suppressions de référentiels passent après les mises à jour des tâches.
    for (const item of orderedDirty(await records(scope)).filter(r => r.type !== 'task' && r.deleted)) {
        if (item.conflict) {
            issues++;
            continue;
        }
        const result = await request('/rest/v1/rpc/memorez_apply_change', { method: 'POST', token, body: { p_type: item.type, p_id: item.id, p_payload: item.value, p_expected: item.revision || 0, p_deleted: true } });
        if (result?.status === 'ok') {
            await markSynced(scope, item.type, item.id, result.version, item.editId);
            count++;
        }
        else {
            await markIssue(scope, item.type, item.id, result?.message || result?.status || 'Suppression refusée', result?.remote || null);
            issues++;
        }
    }
    return { count, issues };
}
export async function synchronize(scope, onProgress) {
    const s = await validSession();
    if (scope !== `user:${s.user.id}`)
        throw Error('Espace de données incorrect.');
    const sent = await push(scope, s.access_token, onProgress);
    const remote = await fetchRemote(s.access_token);
    await applyRemote(scope, remote);
    const existing = await records(scope);
    const remoteByKey = new Map(remote.map(r => [`${r.entity_type}|${r.entity_id}`, r]));
    for (const r of existing) {
        if (!r.dirty || r.conflict)
            continue;
        const rr = remoteByKey.get(`${r.type}|${r.id}`);
        if (rr && rr.version > r.revision) {
            await markIssue(scope, r.type, r.id, 'Conflit de version', rr);
        }
    }
    await setMeta(`${scope}:lastSync`, new Date().toISOString());
    const remaining = (await records(scope)).filter(r => r.dirty).length;
    return { ...sent, remaining, downloaded: remote.length };
}
export async function resolveIssue(scope, r, choice) {
    if (choice === 'remote') {
        if (!r.conflict)
            throw Error('Aucune version distante disponible.');
        await acceptRemote(scope, r.type, r.id, r.conflict);
    }
    else if (choice === 'local') {
        await overwriteBase(scope, r.type, r.id, r.conflict?.version ?? r.revision);
    }
    else
        throw Error('Résolution non reconnue.');
}
export async function deleteAccount(scope) {
    const s = await validSession();
    if (scope !== `user:${s.user.id}`)
        throw Error('Compte incorrect.');
    await request('/rest/v1/rpc/memorez_delete_my_account', { method: 'POST', token: s.access_token, body: {} });
    await clearScope(scope);
    logout();
}
