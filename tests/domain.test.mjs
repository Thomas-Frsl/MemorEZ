import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, calendarDays, monday, isoWeekDays, validIntervals, sortIntervals, newLessonRevisions, overlaps, taskConflicts, inDay, canSwap, canReplace, makeDemo, validateImport, buildExport, validateRelations, parseDay, localDay, indexSnapshot } from '../src/domain.mjs';
test('Intervalles fixes et échéances calendaires', () => {
    assert.equal(addDays('2024-02-28', 1), '2024-02-29');
    assert.equal(addDays('2024-02-29', 1), '2024-03-01');
    assert.equal(addDays('2026-12-31', 1), '2027-01-01');
    const l = { id: crypto.randomUUID(), date: '2026-01-10' };
    const revisions = newLessonRevisions(l, [1, 3, 7, 30]);
    assert.deepEqual(revisions.map(r => r.due), ['2026-01-11', '2026-01-13', '2026-01-17', '2026-02-09']);
    assert.ok(revisions.every(r => !r.done));
});
test('Semaines lundi à dimanche, 4 à 6 rangées de calendrier', () => {
    assert.equal(monday('2026-11-12'), '2026-11-09');
    assert.deepEqual(isoWeekDays('2026-11-12').slice(-1), ['2026-11-15']);
    for (const day of ['2026-02-01', '2026-03-01', '2026-10-01', '2026-11-01', '2027-02-01']) {
        const days = calendarDays(day);
        assert.equal(days.length % 7, 0);
        assert.ok(days.length >= 28 && days.length <= 42);
        assert.equal(monday(days[0]), days[0]);
        assert.equal(monday(days.at(-1)), days.at(-7));
    }
});
test('Dates métiers indépendantes de la DST française', () => {
    for (const d of ['2026-03-28', '2026-03-29', '2026-10-24', '2026-10-25'])
        assert.equal(localDay(parseDay(d)), d);
    assert.equal(addDays('2026-03-28', 2), '2026-03-30');
    assert.equal(addDays('2026-10-24', 2), '2026-10-26');
});
test('Contrôles de bornes et collisions', () => {
    assert.equal(overlaps(540, 60, 600, 60), false);
    assert.equal(overlaps(540, 60, 599, 45), true);
    assert.equal(inDay(420, 840), true);
    assert.equal(inDay(420, 841), false);
    assert.equal(inDay(1260, 60), false);
    const tasks = [{ id: 'a', day: '2026-11-12', start: 540, duration: 90 }, { id: 'b', day: '2026-11-12', start: 720, duration: 60 }];
    assert.deepEqual(taskConflicts(tasks, '2026-11-12', 570, 30).map(t => t.id), ['a']);
    assert.deepEqual(taskConflicts(tasks, '2026-11-12', 630, 60).map(t => t.id), []);
    assert.equal(canSwap(tasks, tasks[0], tasks[1]), true);
    assert.equal(canReplace(tasks, { id: 'c', day: '2026-11-12', start: null, duration: 60 }, tasks[0], 540), true);
});
test('Paramètres de révision sans doublons', () => {
    assert.ok(validIntervals([1, 3, 7, 30]));
    assert.equal(validIntervals([1, 1, 3]), false);
    assert.equal(validIntervals([0, 2]), false);
    assert.equal(validIntervals([]), false);
    assert.deepEqual(sortIntervals([30, 1, 7]), [1, 7, 30]);
});
test('Jeu de démonstration cohérent, validable, non vide', () => {
    const demo = makeDemo('2026-11-12');
    assert.ok(demo.subject.length >= 4);
    assert.ok(demo.lesson.length >= 4);
    assert.ok(demo.task.length >= 4);
    assert.ok(demo.task.some(x => x.start !== null));
    assert.ok(demo.task.some(x => x.start === null));
    assert.ok(demo.revision.some(x => !x.done));
    assert.ok(validateRelations(demo));
    const records = Object.entries(demo).flatMap(([type, items]) => items.map(value => ({ type, value, deleted: false })));
    const exported = buildExport(records);
    assert.equal(validateImport(exported).length, records.length);
    assert.ok(validateRelations(indexSnapshot(records)));
});
test('Import invalide et références absentes rejetés', () => {
    assert.throws(() => validateImport({ format: 'memorez', version: 9, records: [] }));
    assert.throws(() => validateImport({ format: 'memorez', version: 1, records: [{ type: 'task', value: { id: crypto.randomUUID() } }] }));
    const d = makeDemo('2026-11-12');
    d.subject = [];
    assert.throws(() => validateRelations(d), /Matière manquante/);
});
