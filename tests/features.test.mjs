import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderNotes } from '../src/notes.mjs';
import { autoSyncKey, getAutoSync, setAutoSync } from '../src/device-settings.mjs';
import { completesToday } from '../src/experience.mjs';
test('Notes: liens HTTP(S) et www cliquables, ponctuation exclue', () => {
    const html = renderNotes('Voir https://example.org/a?x=1&y=2, puis www.example.com/test.');
    assert.match(html, /href="https:\/\/example.org\/a\?x=1&amp;y=2"/);
    assert.match(html, /href="https:\/\/www.example.com\/test"/);
    assert.match(html, />www.example.com\/test<\/a>\./);
    assert.match(html, /rel="noopener noreferrer"/);
    assert.match(html, /referrerpolicy="no-referrer"/);
});
test('Notes: HTML et tentative d’injection non exécutables', () => {
    const html = renderNotes('<script>alert(1)</script> https://example.org/" onclick="alert(1)');
    assert.ok(!html.includes('<script>'));
    assert.ok(!html.includes('<img'));
    assert.ok(!html.includes('href="javascript:'));
    assert.match(html, /&lt;script&gt;/);
    assert.ok(!html.includes(' onclick="'));
});
test('Réussite uniquement à la dernière validation du jour', () => {
    const x = [{ id: 'a', due: '2026-11-13', done: true }, { id: 'b', due: '2026-11-13', done: false }, { id: 'c', due: '2026-11-12', done: false }];
    assert.equal(completesToday(x, 'b', '2026-11-13'), true);
    assert.equal(completesToday(x, 'a', '2026-11-13'), false);
    assert.equal(completesToday(x, 'c', '2026-11-13'), false);
    assert.equal(completesToday([{ ...x[0], done: false }, x[1]], 'b', '2026-11-13'), false);
    assert.equal(completesToday([], 'b', '2026-11-13'), false);
});
test('Auto-sync désactivée par défaut et confinée au navigateur et au compte', () => {
    const db = new Map(), storage = { getItem: k => db.get(k) || null, setItem: (k, v) => db.set(k, v), removeItem: k => db.delete(k) };
    const a = 'user:11111111-1111-4111-8111-111111111111';
    const b = 'user:22222222-2222-4222-8222-222222222222';
    const otherStorage = { getItem: () => null, setItem() {
        }, removeItem() {
        } };
    assert.equal(getAutoSync(a, storage), false);
    setAutoSync(a, true, storage);
    assert.equal(getAutoSync(a, storage), true);
    assert.equal(getAutoSync(b, storage), false);
    assert.equal(getAutoSync(a, otherStorage), false);
    assert.equal(getAutoSync('demo', storage), false);
    assert.equal(db.has(autoSyncKey(a)), true);
    setAutoSync(a, false, storage);
    assert.equal(getAutoSync(a, storage), false);
});
