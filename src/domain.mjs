export const TYPES = ['subject', 'category', 'tag', 'lesson', 'revision', 'task', 'preference'];
export const SYNC_ORDER = ['subject', 'category', 'tag', 'lesson', 'revision', 'task', 'preference'];
export const PREFERENCE_ID = '00000000-0000-4000-8000-000000000001';
export const DAY_START = 7 * 60;
export const DAY_END = 21 * 60;
export const HOUR_PX = 72;
export const DEFAULT_INTERVALS = [1, 3, 7, 30];
export const DEFAULT_COLORS = ['#4779d8', '#a063ba', '#db855c', '#329b83', '#d2aa36', '#8b9ac1'];
export const uid = () => crypto.randomUUID();
export const stamp = () => new Date().toISOString();
export const pad = n => String(n).padStart(2, '0');
export function localDay(d = new Date()) {
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export function parseDay(s) {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d, 12, 0, 0);
}
export function addDays(day, n) {
    const d = parseDay(day);
    d.setDate(d.getDate() + n);
    return localDay(d);
}
export function addMonths(day, n) {
    const d = parseDay(day);
    d.setDate(1);
    d.setMonth(d.getMonth() + n);
    return localDay(d);
}
export function monthStart(day) {
    return day.slice(0, 7) + '-01';
}
export function monday(day) {
    const d = parseDay(day);
    return addDays(day, -(d.getDay() + 6) % 7);
}
export function isoWeekDays(day) {
    const m = monday(day);
    return Array.from({ length: 7 }, (_, i) => addDays(m, i));
}
export function calendarDays(day) {
    const first = monday(monthStart(day));
    const last = addDays(addMonths(monthStart(day), 1), -1);
    const epoch = d => {
        const [y, m, day] = d.split('-').map(Number);
        return Date.UTC(y, m - 1, day);
    };
    const count = Math.ceil(((epoch(last) - epoch(first)) / 86400000 + 1) / 7) * 7;
    return Array.from({ length: count }, (_, i) => addDays(first, i));
}
export function dayLabel(day, opts = { day: 'numeric', month: 'long' }) {
    return new Intl.DateTimeFormat('fr-FR', opts).format(parseDay(day));
}
export function monthLabel(day) {
    return new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' }).format(parseDay(day));
}
export function weekdayLabel(day, short = false) {
    return new Intl.DateTimeFormat('fr-FR', { weekday: short ? 'short' : 'long' }).format(parseDay(day));
}
export function hhmm(minutes) {
    return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}
export function clamp(n, a, b) {
    return Math.max(a, Math.min(b, n));
}
export function snap(n, step) {
    return Math.round(n / step) * step;
}
export function validIntervals(list) {
    return Array.isArray(list) && list.length > 0 && list.every(n => Number.isInteger(n) && n > 0) && new Set(list).size === list.length;
}
export function sortIntervals(list) {
    return [...list].sort((a, b) => a - b);
}
export function newLessonRevisions(lesson, intervals) {
    return intervals.map(interval => ({ id: uid(), lessonId: lesson.id, due: addDays(lesson.date, interval), interval, done: false, doneAt: null }));
}
export function live(snapshot, type) {
    return (snapshot[type] || []).filter(x => !x.deleted);
}
export function newTask(data) {
    return { id: uid(), title: data.title.trim(), description: data.description?.trim() || '', subjectId: data.subjectId, categoryId: data.categoryId, day: data.day, duration: data.duration || 60, start: null, done: false, tagIds: [] };
}
export function overlaps(aStart, aDuration, bStart, bDuration) {
    return aStart < bStart + bDuration && bStart < aStart + aDuration;
}
export function taskConflicts(tasks, day, start, duration, exclude = []) {
    if (start == null)
        return [];
    return tasks.filter(t => t.day === day && t.start != null && !exclude.includes(t.id) && overlaps(start, duration, t.start, t.duration));
}
export function inDay(start, duration) {
    return Number.isInteger(start) && Number.isInteger(duration) && duration > 0 && start >= DAY_START && start + duration <= DAY_END;
}
export function canSwap(tasks, moving, target) {
    if (moving.id === target.id || moving.start == null || target.start == null || moving.day !== target.day)
        return false;
    return inDay(target.start, moving.duration) && inDay(moving.start, target.duration) && taskConflicts(tasks, moving.day, target.start, moving.duration, [moving.id, target.id]).length === 0 && taskConflicts(tasks, target.day, moving.start, target.duration, [moving.id, target.id]).length === 0;
}
export function canReplace(tasks, moving, target, start) {
    return moving.start === null && inDay(start, moving.duration) && taskConflicts(tasks, moving.day, start, moving.duration, [moving.id, target.id]).length === 0;
}
export function indexSnapshot(entries) {
    const result = Object.fromEntries(TYPES.map(x => [x, []]));
    for (const e of entries) {
        if (!e.deleted && result[e.type])
            result[e.type].push({ ...e.value });
    }
    return result;
}
export function lessonProgress(lesson, revisions) {
    const r = revisions.filter(x => x.lessonId === lesson.id);
    const done = r.filter(x => x.done).length;
    return { done, total: r.length };
}
export function makeDemo(today = localDay()) {
    const subjects = [['Mathématiques', '#4779d8'], ['Physique-Chimie', '#9970c6'], ['Histoire', '#e58d67'], ['Anglais', '#45a18d'], ['Programmation', '#cfab49']].map(([name, color]) => ({ id: uid(), name, color, archived: false }));
    const categories = [['À réviser', '#6086bb'], ['Exercices', '#53a18d'], ['À approfondir', '#bd87aa']].map(([name, color], i) => ({ id: uid(), name, color, archived: false, order: i }));
    const tags = [['Prioritaire', '#dc725c', '!'], ['Contrôle', '#9275c9', '◆'], ['À revoir', '#529e92', '↻']].map(([name, color, symbol]) => ({ id: uid(), name, color, symbol }));
    const defs = [['Équations du second degré', 0, -3], ['Les lois de Newton', 1, -7], ['La Révolution française', 2, -1], ['Verbes irréguliers', 3, -30], ['Algorithmes de tri', 4, -2], ['Les fonctions', 0, -6], ['Les vecteurs', 1, -14], ['La Guerre froide', 2, -5]];
    const lessons = [], revisions = [];
    for (const [title, si, delta] of defs) {
        const l = { id: uid(), title, subjectId: subjects[si].id, date: addDays(today, delta), notes: '', intervals: [...DEFAULT_INTERVALS], archived: false };
        lessons.push(l);
        const r = newLessonRevisions(l, l.intervals);
        for (const rev of r) {
            if (rev.due < today && (revisions.length + si) % 3 === 0) {
                rev.done = true;
                rev.doneAt = stamp();
            }
        }
        revisions.push(...r);
    }
    const tasks = [
        { title: 'Exercices sur les fonctions', si: 0, ci: 1, offset: 0, start: 9 * 60, duration: 90, tag: [0] },
        { title: 'Réviser le chapitre 4', si: 1, ci: 0, offset: 0, start: 11 * 60, duration: 60, tag: [1] },
        { title: 'Fiche de vocabulaire', si: 3, ci: 0, offset: 0, start: 14 * 60, duration: 45, tag: [] },
        { title: 'Projet Java', si: 4, ci: 2, offset: 0, start: null, duration: 60, tag: [2] },
        { title: 'Problèmes de géométrie', si: 0, ci: 1, offset: 0, start: null, duration: 60, tag: [] },
        { title: 'Lecture du chapitre 6', si: 2, ci: 0, offset: 0, start: null, duration: 45, tag: [] },
        { title: 'Synthèse de cours', si: 2, ci: 2, offset: 1, start: 10 * 60, duration: 60, tag: [] },
    ].map((t, i) => ({ id: uid(), title: t.title, description: '', subjectId: subjects[t.si].id, categoryId: categories[t.ci].id, day: addDays(today, t.offset), start: t.start, duration: t.duration, done: i === 2, tagIds: t.tag.map(j => tags[j].id) }));
    return { subject: subjects, category: categories, tag: tags, lesson: lessons, revision: revisions, task: tasks, preference: [{ id: PREFERENCE_ID, theme: 'system', intervals: [...DEFAULT_INTERVALS] }] };
}
export function validateRecord(type, v) {
    if (!TYPES.includes(type) || !v || typeof v !== 'object' || !isUuid(v.id))
        return false;
    if (type === 'preference')
        return ['light', 'dark', 'system'].includes(v.theme) && validIntervals(v.intervals);
    if (type === 'subject' || type === 'category')
        return typeof v.name === 'string' && /^#[0-9a-f]{6}$/i.test(v.color);
    if (type === 'tag')
        return typeof v.name === 'string' && /^#[0-9a-f]{6}$/i.test(v.color) && (v.symbol == null || typeof v.symbol === 'string');
    if (type === 'lesson')
        return typeof v.title === 'string' && isUuid(v.subjectId) && dayValid(v.date) && validIntervals(v.intervals);
    if (type === 'revision')
        return isUuid(v.lessonId) && dayValid(v.due) && Number.isInteger(v.interval) && v.interval > 0 && typeof v.done === 'boolean';
    if (type === 'task')
        return typeof v.title === 'string' && isUuid(v.subjectId) && isUuid(v.categoryId) && dayValid(v.day) && Number.isInteger(v.duration) && v.duration > 0 && (v.start == null || inDay(v.start, v.duration)) && Array.isArray(v.tagIds) && v.tagIds.every(isUuid) && typeof v.done === 'boolean';
    return false;
}
export function isUuid(v) {
    return typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
}
export function dayValid(v) {
    return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && localDay(parseDay(v)) === v;
}
export function validateImport(obj) {
    if (!obj || obj.format !== 'memorez' || obj.version !== 1 || !Array.isArray(obj.records) || obj.records.length > 25000)
        throw Error('Format de sauvegarde non reconnu.');
    const unique = new Set();
    for (const r of obj.records) {
        if (!r || !validateRecord(r.type, r.value)) {
            throw Error('Enregistrement de sauvegarde invalide.');
        }
        const key = `${r.type}:${r.value.id}`;
        if (unique.has(key))
            throw Error('Enregistrement dupliqué.');
        unique.add(key);
    }
    return obj.records;
}
export function validateRelations(groups) {
    const ids = type => new Set((groups[type] || []).map(x => x.id));
    const subj = ids('subject'), cats = ids('category'), lesson = ids('lesson'), tag = ids('tag');
    for (const l of groups.lesson || [])
        if (!subj.has(l.subjectId))
            throw Error(`Matière manquante pour la leçon « ${l.title} ».`);
    for (const r of groups.revision || [])
        if (!lesson.has(r.lessonId))
            throw Error('Une révision fait référence à une leçon absente.');
    for (const t of groups.task || []) {
        if (!subj.has(t.subjectId) || !cats.has(t.categoryId) || t.tagIds.some(id => !tag.has(id)))
            throw Error(`Référence manquante pour la tâche « ${t.title} ».`);
        if (t.start != null && taskConflicts(groups.task, t.day, t.start, t.duration, [t.id]).length)
            throw Error(`Chevauchement horaire détecté pour « ${t.title} ».`);
    }
    return true;
}
export function buildExport(entries) {
    return { format: 'memorez', version: 1, exportedAt: stamp(), records: entries.filter(e => !e.deleted).map(e => ({ type: e.type, value: e.value })) };
}
