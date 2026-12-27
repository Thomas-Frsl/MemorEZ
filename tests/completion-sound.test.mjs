import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_COMPLETION_SOUND_BYTES, completionSoundKey, validateCompletionSound } from '../src/completion-sound.mjs';
test('Import du son : formats compatibles, taille et nom contrôlés', () => {
    for (const [name, type] of [['ok.mp3', 'audio/mpeg'], ['ok.wav', 'audio/wav'], ['ok.ogg', 'audio/ogg'], ['ok.m4a', 'audio/mp4'], ['ok.webm', 'audio/webm']]) {
        const entry = validateCompletionSound({ name, type, size: 1234 });
        assert.ok(entry.mime.startsWith('audio/'));
    }
    assert.equal(validateCompletionSound({ name: 'folder\\son.mp3', type: 'audio/mpeg', size: 42 }).name, 'son.mp3');
    assert.throws(() => validateCompletionSound({ name: 'payload.svg', type: 'image/svg+xml', size: 123 }), /Formats/);
    assert.throws(() => validateCompletionSound({ name: 'bad.mp3', type: 'text/html', size: 123 }), /Type de fichier/);
    assert.throws(() => validateCompletionSound({ name: 'long.mp3', type: 'audio/mpeg', size: MAX_COMPLETION_SOUND_BYTES + 1 }), /3 Mo/);
    assert.throws(() => validateCompletionSound({ name: 'empty.mp3', type: 'audio/mpeg', size: 0 }), /valide/);
});
test('Son propre au compte et au navigateur, non synchronisé', () => {
    assert.notEqual(completionSoundKey('demo'), completionSoundKey('user:11111111-1111-4111-8111-111111111111'));
    assert.notEqual(completionSoundKey('user:11111111-1111-4111-8111-111111111111'), completionSoundKey('user:22222222-2222-4222-8222-222222222222'));
    assert.throws(() => completionSoundKey('user:bad'), /invalide/);
});
