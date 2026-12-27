// Device-local animation preference. It is never added to synchronized records.
const KEY = 'memorez:device:motion';
const MODES = new Set(['system', 'force', 'off']);
export function motionMode(storage = globalThis.localStorage) {
    try {
        const value = storage.getItem(KEY);
        return MODES.has(value) ? value : 'system';
    }
    catch {
        return 'system';
    }
}
export function setMotionMode(value, storage = globalThis.localStorage) {
    if (!MODES.has(value))
        throw Error('Mode d’animation invalide');
    if (value === 'system')
        storage.removeItem(KEY);
    else
        storage.setItem(KEY, value);
}
export function mayAnimate(mode, systemReduced) {
    if (mode === 'force')
        return true;
    if (mode === 'off')
        return false;
    return !systemReduced;
}
