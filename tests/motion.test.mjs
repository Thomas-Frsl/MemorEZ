import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { motionMode, setMotionMode, mayAnimate } from '../src/motion.mjs';
function store() {
    const m = new Map();
    return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k) };
}
test('Préférence d’animations conservée uniquement sur cet appareil', () => {
    const a = store(), b = store();
    assert.equal(motionMode(a), 'system');
    setMotionMode('force', a);
    assert.equal(motionMode(a), 'force');
    assert.equal(motionMode(b), 'system');
    setMotionMode('off', a);
    assert.equal(motionMode(a), 'off');
    setMotionMode('system', a);
    assert.equal(motionMode(a), 'system');
    assert.throws(() => setMotionMode('invalid', a));
});
test('Mode système respecte reduced-motion, override explicite le contourne', () => {
    assert.equal(mayAnimate('system', true), false);
    assert.equal(mayAnimate('system', false), true);
    assert.equal(mayAnimate('force', true), true);
    assert.equal(mayAnimate('force', false), true);
    assert.equal(mayAnimate('off', false), false);
});
test('Menu en place pendant les transitions et confettis démarrés après rendu', async () => {
    const app = await readFile(new URL('../src/app.mjs', import.meta.url), 'utf8');
    const css = await readFile(new URL('../styles.css', import.meta.url), 'utf8');
    assert.match(app, /case 'fab-menu':\s*setFloatingMenu\(!st\.menu\);/);
    assert.match(app, /function setFloatingMenu\(open\)/);
    assert.match(app, /requestAnimationFrame\(\(\)\s*=>\s*\{\s*if\s*\(!card\.isConnected\)/);
    assert.match(app, /case 'completion-preview'/);
    assert.match(css, /\.card-confetti\.play i\s*\{\s*animation:\s*card-confetti-fly/);
    assert.match(css, /html\[data-motion-mode="force"\] \.today-card\.completion-bounce/);
    assert.match(css, /html\[data-motion-mode="force"\] \.fab-menu/);
});
