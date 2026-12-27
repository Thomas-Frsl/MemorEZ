// Never place this preference in synchronized user records.
const PREFIX = 'memorez:device:autoSync:';
export function autoSyncKey(scope) {
    if (typeof scope !== 'string' || !/^user:[0-9a-f-]{36}$/i.test(scope))
        throw Error('Compte invalide');
    return PREFIX + scope;
}
export function getAutoSync(scope, storage = globalThis.localStorage) {
    if (!scope || !scope.startsWith('user:'))
        return false;
    try {
        return storage.getItem(autoSyncKey(scope)) === 'yes';
    }
    catch {
        return false;
    }
}
export function setAutoSync(scope, enabled, storage = globalThis.localStorage) {
    const key = autoSyncKey(scope);
    if (enabled)
        storage.setItem(key, 'yes');
    else
        storage.removeItem(key);
}
