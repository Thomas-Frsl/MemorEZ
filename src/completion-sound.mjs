import { meta, setMeta } from './db.mjs';
export const MAX_COMPLETION_SOUND_BYTES = 3000000;
const MIME_BY_EXTENSION = { mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', m4a: 'audio/mp4', mp4: 'audio/mp4', webm: 'audio/webm' };
const ALLOWED_MIME = new Set(['audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav', 'audio/wave', 'audio/ogg', 'audio/mp4', 'audio/x-m4a', 'audio/aac', 'audio/webm']);
export function completionSoundKey(scope) {
    if (scope !== 'demo' && !/^user:[0-9a-f-]{36}$/i.test(scope || ''))
        throw Error('Espace de stockage invalide.');
    return `device:completionSound:${scope}`;
}
export function validateCompletionSound(file) {
    if (!file || typeof file.name !== 'string' || !Number.isFinite(file.size) || file.size <= 0)
        throw Error('Sélectionnez un fichier audio valide.');
    if (file.size > MAX_COMPLETION_SOUND_BYTES)
        throw Error('Ce son dépasse la limite de 3 Mo.');
    const rawName = file.name.split(/[\\/]/).pop().trim();
    const ext = rawName.split('.').pop()?.toLowerCase();
    const format = MIME_BY_EXTENSION[ext];
    if (!format)
        throw Error('Formats acceptés : MP3, WAV, OGG, M4A, MP4, WebM.');
    const mime = String(file.type || '').toLowerCase().split(';')[0];
    if (mime && !ALLOWED_MIME.has(mime))
        throw Error('Type de fichier audio non accepté.');
    return { name: rawName.slice(0, 130), mime: format, size: file.size };
}
export async function readCompletionSound(scope) {
    const value = await meta(completionSoundKey(scope));
    return value?.blob instanceof Blob ? value : null;
}
export async function storeCompletionSound(scope, file) {
    const { name, mime, size } = validateCompletionSound(file);
    const blob = new Blob([file], { type: mime });
    await setMeta(completionSoundKey(scope), { name, mime, size, blob });
    return { name, mime, size };
}
export async function removeCompletionSound(scope) {
    await setMeta(completionSoundKey(scope), null);
}
