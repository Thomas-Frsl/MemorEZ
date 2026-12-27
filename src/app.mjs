import { TYPES, SYNC_ORDER, PREFERENCE_ID, DAY_START, DAY_END, HOUR_PX, DEFAULT_INTERVALS, uid, stamp, localDay, parseDay, addDays, addMonths, monthStart, monday, isoWeekDays, calendarDays, dayLabel, monthLabel, weekdayLabel, hhmm, clamp, snap, validIntervals, sortIntervals, newLessonRevisions, live, indexSnapshot, lessonProgress, newTask, overlaps, taskConflicts, inDay, canSwap, canReplace, isUuid, validateImport } from './domain.mjs';
import { records, batch, upsert, remove, setRecordDirect, getRecord, meta, setMeta, seedDemo, resetDemo, exportScope, importScope, pendingCount } from './db.mjs';
import { getBackend, saveBackend, getSession, login, register, logout, recoverPassword, updatePassword, synchronize, resolveIssue, deleteAccount } from './sync.mjs';
import { renderNotes } from './notes.mjs';
import { getAutoSync, setAutoSync } from './device-settings.mjs';
import { completesToday } from './experience.mjs';
import { motionMode, setMotionMode, mayAnimate } from './motion.mjs';
import { readCompletionSound, storeCompletionSound, removeCompletionSound } from './completion-sound.mjs';
const $ = s => document.querySelector(s);
const root = $('#app');
const today = () => localDay();
const st = { scope: null, session: null, screen: 'reviews', authView: 'login', view: 'month', calDay: today(), selectedDay: today(), orgDay: today(), modal: null, menu: false, context: null, overdueOpen: false, busy: false, records: [], data: Object.fromEntries(TYPES.map(t => [t, []])), pref: null, filter: '', tagFilter: '', step: 15, notices: [], syncResult: null, initialDownload: false, recoveryToken: null };
const h = x => String(x ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeColor = x => /^#[0-9a-f]{6}$/i.test(x || '') ? x : '#647aa0';
const attr = x => h(x);
const button = (action, label, cls = '') => `<button type="button" data-action="${action}" class="${cls}">${label}</button>`;
const longDate = d => dayLabel(d, { weekday: 'long', day: 'numeric', month: 'long' });
const options = (items, id, caption = 'Sélectionner') => `<option value="">${h(caption)}</option>${items.map(x => `<option value="${h(x.id)}" ${x.id === id ? 'selected' : ''}>${h(x.name)}</option>`).join('')}`;
const pref = () => st.pref || { id: PREFERENCE_ID, theme: 'system', intervals: [...DEFAULT_INTERVALS], completionAnimation: true, completionSound: true };
const subjects = () => live(st.data, 'subject').sort((a, b) => a.name.localeCompare(b.name, 'fr'));
const activeSubjects = () => subjects().filter(x => !x.archived);
const categories = () => live(st.data, 'category').sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'fr'));
const activeCategories = () => categories().filter(x => !x.archived);
const tags = () => live(st.data, 'tag').sort((a, b) => a.name.localeCompare(b.name, 'fr'));
const lessons = () => live(st.data, 'lesson');
const revisions = () => live(st.data, 'revision');
const tasks = () => live(st.data, 'task');
const find = (type, id) => st.data[type]?.find(x => x.id === id);
const subject = (id) => find('subject', id) || { name: 'Matière indisponible', color: '#8a97ad' };
const category = (id) => find('category', id) || { name: 'Catégorie inconnue', color: '#8a97ad' };
const matterDot = (id, big = false) => `<span aria-hidden="true" class="subject-dot ${big ? 'big' : ''}" style="background:${safeColor(subject(id).color)}"></span>`;
function applyMotionMode() {
    document.documentElement.dataset.motionMode = motionMode();
}
function applyTheme() {
    const t = pref().theme;
    const effective = t === 'system' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : t;
    document.documentElement.dataset.theme = effective;
    document.querySelector('meta[name="theme-color"]').content = effective === 'dark' ? '#101a2a' : '#f6f8fc';
}
async function reload() {
    if (!st.scope)
        return render();
    st.records = await records(st.scope);
    st.data = indexSnapshot(st.records);
    st.pref = find('preference', PREFERENCE_ID) || null;
    applyTheme();
    render();
}
function toast(message, type = 'info') {
    const item = document.createElement('div');
    item.className = `toast ${type}`;
    item.textContent = message;
    $('#toast-root').append(item);
    setTimeout(() => {
        item.remove();
    }, 5600);
}
async function write(type, value) {
    await upsert(st.scope, type, value);
    await reload();
    queueAutoSync();
}
async function writeBatch(changes) {
    await batch(st.scope, changes);
    await reload();
    queueAutoSync();
}
function confirmAction(message) {
    return window.confirm(message);
}
function relativeBadge(due) {
    const diff = Math.round((parseDay(due) - parseDay(today())) / 86400000);
    return diff === 0 ? 'Aujourd’hui' : diff === 1 ? 'Demain' : diff < 0 ? `Il y a ${-diff} j` : `Dans ${diff} j`;
}
function icon(name) {
    const icons = { calendar: '▦', organization: '▤', settings: '⚙', lessons: '▣', plus: '+', menu: '☷', sync: '↻', chevron: '⌄', close: '×', left: '‹', right: '›', edit: '✎', delete: '✕', archive: '◫', up: '↑', down: '↓', info: 'ⓘ', check: '✓' };
    return icons[name] || name;
}
function pendingChanges() {
    return st.scope !== 'demo' && st.records.some(r => r.dirty);
}
function syncBadge() {
    return pendingChanges() ? '<span class="sync-notice-dot" aria-label="Modifications non synchronisées"></span>' : '';
}
function header() {
    const isDemo = st.scope === 'demo';
    const email = st.session?.user?.email || '';
    const pending = st.records.filter(r => r.dirty).length;
    return `<header class="topbar"><button class="brand" data-action="home" aria-label="Accueil MemorEZ"><span class="brand-symbol">M.</span> MemorEZ</button><nav class="nav" aria-label="Navigation principale"><button data-action="home" class="${st.screen === 'reviews' ? 'active' : ''}">Révisions</button><button data-action="organization" class="${st.screen === 'organization' ? 'active' : ''}">Organisation</button></nav><div class="top-spacer"></div><div class="top-actions"><button class="round-icon settings-access" data-action="settings" title="Paramètres${pendingChanges() ? ' · ' + pending + ' en attente' : ''}" aria-label="Paramètres${pendingChanges() ? ' : modifications non synchronisées' : ''}">⚙${syncBadge()}</button><button class="account-pill" data-action="settings" title="${h(isDemo ? 'Mode Tester' : email)}"><span class="avatar">${isDemo ? 'T' : h(email.charAt(0).toUpperCase() || 'U')}</span><span>${isDemo ? 'Mode Tester' : h(email)}</span></button></div></header>`;
}
function fab() {
    if (st.screen !== 'reviews')
        return '';
    return `<div class="fab-stack"><div class="fab-menu ${st.menu ? 'open' : ''}" ${st.menu ? '' : 'inert aria-hidden="true"'}><button data-action="organization"><span class="menu-label">Organisation</span></button><button data-action="lessons"><span class="menu-label">Mes leçons</span></button><button data-action="settings" class="menu-settings"><span class="menu-label">Paramètres${syncBadge()}</span></button></div><button class="fab secondary" data-action="fab-menu" aria-label="Menu secondaire" aria-expanded="${st.menu}"><span class="${st.menu ? 'close-mark' : 'menu-mark'}" aria-hidden="true"></span></button><button class="fab primary" data-action="new-lesson" aria-label="Nouvelle leçon" title="Nouvelle leçon"><span class="plus-mark" aria-hidden="true"></span></button></div>`;
}
function setFloatingMenu(open) {
    st.menu = Boolean(open);
    const menu = document.querySelector('.fab-menu');
    const toggle = document.querySelector('[data-action="fab-menu"]');
    if (!menu || !toggle) {
        render();
        return;
    }
    menu.classList.toggle('open', st.menu);
    if (st.menu) {
        menu.removeAttribute('inert');
        menu.removeAttribute('aria-hidden');
    }
    else {
        menu.setAttribute('inert', '');
        menu.setAttribute('aria-hidden', 'true');
    }
    toggle.setAttribute('aria-expanded', String(st.menu));
    const glyph = toggle.querySelector('span');
    if (glyph)
        glyph.className = st.menu ? 'close-mark' : 'menu-mark';
}
function render() {
    if (!st.scope) {
        root.innerHTML = `<div class="app-shell"><header class="topbar"><div class="brand"><span class="brand-symbol">M.</span> MemorEZ</div></header>${authView()}</div>${st.modal ? modalView() : ''}`;
        return;
    }
    const content = st.screen === 'reviews' ? reviewsView() : st.screen === 'organization' ? organizationView() : settingsView();
    root.innerHTML = `<div class="app-shell">${header()}<main class="layout">${content}</main>${fab()}</div>${st.modal ? modalView() : ''}${st.context ? contextView() : ''}`;
}
function authView() {
    const configured = !!getBackend().url && !!getBackend().anonKey;
    const signup = st.authView === 'register';
    const recovering = st.authView === 'recover';
    return `<main class="auth-page"><section class="auth-wrap"><aside class="auth-aside"><span class="brand-symbol">M.</span><h1>Un espace pour<br>aller plus loin.</h1><p>Retrouvez votre rythme de révision et organisez vos journées, en toute simplicité.</p><div class="auth-features"><span><i>✓</i> Révisions espacées J+1, J+3, J+7, J+30</span><span><i>✓</i> Planning personnalisable</span><span><i>✓</i> Utilisable hors connexion</span></div></aside><div class="auth-main"><h2>${recovering ? 'Mot de passe oublié' : signup ? 'Créer un compte' : 'Bienvenue sur MemorEZ'}</h2><p>${recovering ? 'Recevez un lien de réinitialisation à votre adresse.' : signup ? 'Créez votre espace personnel.' : 'Connectez-vous pour retrouver vos données sur vos appareils.'}</p><form id="auth-form"><div class="field"><label for="auth-email">Adresse e-mail</label><input id="auth-email" name="email" type="email" autocomplete="username" required placeholder="vous@exemple.fr" ${configured ? '' : 'disabled'}></div>${recovering ? '' : `<div class="field"><label for="auth-password">Mot de passe</label><input id="auth-password" name="password" type="password" autocomplete="${signup ? 'new-password' : 'current-password'}" minlength="6" required placeholder="••••••••" ${configured ? '' : 'disabled'}></div>`}<button type="submit" class="button wide" ${!configured ? 'disabled' : ''}>${recovering ? 'Envoyer le lien' : signup ? 'Créer mon compte' : 'Se connecter'}</button></form>${!signup && !recovering ? `<div class="auth-config" style="margin-top:10px">${button('auth-recover', 'Mot de passe oublié ?')}</div>` : ''}<div class="separator">ou</div>${button('try', 'Tester sans compte', 'button ghost wide')}<p class="auth-hint">Le mode Tester utilise un espace local fictif, sans compte ni connexion au serveur.</p><div class="auth-switch">${recovering ? 'Vous avez votre mot de passe ?' : signup ? 'Déjà inscrit ?' : 'Pas encore de compte ?'} ${button(signup || recovering ? 'auth-login' : 'auth-register', signup || recovering ? 'Se connecter' : 'Créer un compte')}</div><div class="auth-config">${configured ? 'Backend configuré' : 'Backend non configuré'} · ${button('backend-config', 'Configurer Supabase')}</div></div></section></main>`;
}
function reviewsView() {
    const day = today(), due = revisions().filter(r => r.due === day);
    const done = due.filter(r => r.done).length;
    return `<div class="page-heading"><div><div class="eyebrow">Votre espace de révision</div><h1>Chaque jour compte.</h1><p>Avancez à votre rythme, une leçon après l'autre.</p></div><div class="heading-meta"><strong>${done} / ${due.length}</strong>révisions du jour terminées</div></div>${st.initialDownload ? `<div class="info-banner">Nouveau compte sur cet appareil : utilisez « Synchroniser maintenant » dans les paramètres pour télécharger vos données distantes.</div>` : ''}<div class="section-grid"><section class="card calendar-card">${calendarView()}</section><aside class="right-stack"><section class="card side-card today-card" data-completion-card>${todayCard()}</section><section class="card side-card">${upcomingCard()}</section></aside></div>`;
}
function calendarView() {
    const isMonth = st.view === 'month';
    const title = isMonth ? monthLabel(st.calDay) : `${dayLabel(monday(st.selectedDay), { day: 'numeric', month: 'short' })} — ${dayLabel(addDays(monday(st.selectedDay), 6), { day: 'numeric', month: 'short', year: 'numeric' })}`;
    return `<div class="card-header"><h2>${h(title)}</h2><div class="header-controls">${button('cal-prev', icon('left'), 'tiny-button')}${button('cal-next', icon('right'), 'tiny-button')}${button('cal-today', 'Aujourd’hui', 'today-btn')}<div class="segmented" role="group" aria-label="Vue du calendrier">${button('cal-month', 'Mois', isMonth ? 'selected' : '')}${button('cal-week', 'Semaine', !isMonth ? 'selected' : '')}</div></div></div>${isMonth ? monthView() : weekView()}<div class="legend">${subjects().slice(0, 6).map(s => `<span class="legend-item"><i class="legend-dot" style="background:${safeColor(s.color)}"></i>${h(s.name)}</span>`).join('')}</div>`;
}
function monthView() {
    const days = calendarDays(st.calDay), max = window.innerWidth < 620 ? 2 : window.innerWidth < 1050 ? 3 : 4;
    return `<div class="calendar-grid">${['lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.', 'dim.'].map(d => `<span class="weekday">${d}</span>`).join('')}${days.map(d => {
        const r = revisions().filter(x => x.due === d);
        const by = new Map();
        for (const x of r) {
            const id = find('lesson', x.lessonId)?.subjectId;
            if (id)
                by.set(id, (by.get(id) || 0) + 1);
        }
        const values = [...by];
        const maxVisible = values.length > max ? max - 1 : max;
        return `<button type="button" class="calendar-cell ${d.slice(0, 7) !== st.calDay.slice(0, 7) ? 'outside' : ''} ${d === today() ? 'today' : ''} ${d === st.selectedDay ? 'selected' : ''}" data-action="day-open" data-day="${d}" aria-label="${h(longDate(d))}, ${r.length} révision(s)"><span class="day-number">${Number(d.slice(8))}</span><span class="calendar-dots">${values.slice(0, maxVisible).map(([sid, num]) => `<span class="cal-dot" style="background:${safeColor(subject(sid).color)}" title="${h(subject(sid).name)} : ${num}">${num > 1 ? num : ''}</span>`).join('')}${values.length > maxVisible ? `<span class="cal-extra">+${values.length - maxVisible}</span>` : ''}</span></button>`;
    }).join('')}</div>`;
}
function weekView() {
    return `<div class="week-view">${isoWeekDays(st.selectedDay).map(d => {
        const rs = revisions().filter(r => r.due === d), count = rs.filter(r => !r.done).length;
        return `<div class="week-day ${d === today() ? 'active' : ''} ${d === st.selectedDay ? 'selected' : ''}"><div class="week-head"><button data-action="day-open" data-day="${d}">${h(longDate(d))}</button><small>${count} en attente</small></div><div class="week-content">${rs.length ? rs.map(r => reviewRow(r)).join('') : '<div class="week-empty">Aucune révision</div>'}</div></div>`;
    }).join('')}</div>`;
}
function reviewRow(rev, showDate = false) {
    const lesson = find('lesson', rev.lessonId) || { title: 'Leçon supprimée', subjectId: '' };
    return `<div class="review-row ${rev.done ? 'done' : ''}"><button class="review-check" data-action="revision-toggle" data-id="${rev.id}" aria-label="${rev.done ? 'Annuler' : 'Terminer'} la révision de ${h(lesson.title)}" title="Marquer comme ${rev.done ? 'non faite' : 'faite'}"><span class="check-square">${rev.done ? '✓' : ''}</span></button><button data-action="lesson-detail" data-id="${h(lesson.id || '')}" class="review-open">${matterDot(lesson.subjectId)}<span style="min-width:0;flex:1"><span class="review-title">${h(lesson.title)}</span><span class="review-meta">${h(subject(lesson.subjectId).name)}${showDate ? ' · ' + h(dayLabel(rev.due)) : ''}</span></span></button><span class="review-interval">J+${rev.interval}</span></div>`;
}
function todayCard() {
    const rs = revisions().filter(r => r.due === today()), done = rs.filter(x => x.done).length, overdue = revisions().filter(r => r.due < today() && !r.done).sort((a, b) => a.due.localeCompare(b.due));
    return `<div class="card-top-row"><div><h2>Travail du jour</h2><div class="card-subtitle">${h(longDate(today()))}</div></div><span class="small-date">${rs.length} révision${rs.length > 1 ? 's' : ''}</span></div>${rs.length ? `<div class="review-list">${rs.map(r => reviewRow(r)).join('')}</div>` : `<div class="empty"><span class="empty-icon">✓</span>Aucune révision prévue aujourd'hui.</div>`}<div class="progress-line"><span>Progression</span><span>${done} / ${rs.length} terminées</span></div><div class="progress-track"><div class="progress-fill" style="width:${rs.length ? 100 * done / rs.length : 0}%"></div></div><button class="accordion-trigger ${st.overdueOpen ? 'expanded' : ''}" data-action="overdue-toggle" aria-expanded="${st.overdueOpen}"><span>Pas faits</span><span class="count">${overdue.length}</span><span class="chevron">⌄</span></button>${st.overdueOpen ? `<div class="accordion-content">${overdue.length ? overdue.map(x => reviewRow(x, true)).join('') : '<div class="empty">Aucune révision en retard.</div>'}</div>` : ''}`;
}
function upcomingCard() {
    const upcoming = Array.from({ length: 7 }, (_, i) => {
        const d = addDays(today(), i + 1);
        return { date: d, items: revisions().filter(r => r.due === d && !r.done) };
    }).filter(x => x.items.length);
    return `<h2>À venir</h2><div class="card-subtitle">Les 7 prochains jours</div><div class="upcoming">${upcoming.length ? upcoming.map(d => `<section><div class="upcoming-date">${h(longDate(d.date))}<span class="muted"> · ${d.items.length}</span></div>${d.items.map(r => {
        const lesson = find('lesson', r.lessonId);
        return `<button class="upcoming-row" style="width:100%;text-align:left" data-action="lesson-detail" data-id="${h(lesson?.id || '')}">${matterDot(lesson?.subjectId)}<span class="name">${h(lesson?.title || 'Leçon indisponible')}</span><span class="range">J+${r.interval}</span></button>`;
    }).join('')}</section>`).join('') : `<div class="empty"><span class="empty-icon">☼</span>Rien de prévu sur les sept prochains jours.</div>`}</div>`;
}
function dayDetailView(date) {
    const rs = revisions().filter(r => r.due === date).sort((a, b) => subject(find('lesson', a.lessonId)?.subjectId).name.localeCompare(subject(find('lesson', b.lessonId)?.subjectId).name, 'fr'));
    return `<div class="stat-pills"><span class="stat-pill">${rs.length} révision${rs.length > 1 ? 's' : ''}</span><span class="stat-pill">${rs.filter(r => r.done).length} terminée${rs.filter(r => r.done).length > 1 ? 's' : ''}</span></div><div class="review-list">${rs.length ? rs.map(r => reviewRow(r)).join('') : '<div class="empty">Aucune échéance pour cette journée.</div>'}</div>`;
}
function taskColors(subjectId) {
    const c = safeColor(subject(subjectId).color);
    return `--task-border:${c}55;--task-bg:color-mix(in srgb,${c} 13%,var(--surface))`;
}
function taskTags(t, limit = 3) {
    const a = (t.tagIds || []).map(id => find('tag', id)).filter(Boolean);
    return a.length ? `<div class="tag-pills">${a.slice(0, limit).map(tag => `<button type="button" class="tag-pill" data-action="tag-info" data-id="${tag.id}" title="${h(tag.name)}" style="--tag-color:${safeColor(tag.color)}"><span>${h(tag.symbol || ' ')}</span><span class="tag-full">${h(tag.name)}</span></button>`).join('')}${a.length > limit ? `<span class="tag-overflow">+${a.length - limit}</span>` : ''}</div>` : '';
}
function taskCard(t, planned = false) {
    const cat = category(t.categoryId);
    return `<div class="task ${planned ? 'planned' : 'unplanned'} ${t.done ? 'done' : ''}" data-task-id="${t.id}" tabindex="0" role="group" aria-label="${h(t.title)}, ${t.done ? 'fait' : 'pas fait'}" style="${taskColors(t.subjectId)};${planned ? `top:${(t.start - DAY_START) / 60 * HOUR_PX}px;height:${t.duration / 60 * HOUR_PX - 3}px;` : ''}"><div class="task-content">${planned ? `<div class="task-category">${h(cat.name)}</div>` : ''}<div class="task-title">${h(t.title)}</div>${planned && t.duration >= 60 ? `<div class="task-time">${hhmm(t.start)} — ${hhmm(t.start + t.duration)}</div>` : ''}${taskTags(t, planned ? 4 : 2)}</div>${planned ? '<div class="resize-handle" data-resize="true" title="Modifier la durée" aria-label="Modifier la durée"></div>' : ''}</div>`;
}
function organizationView() {
    const day = st.orgDay, dayTasks = tasks().filter(t => t.day === day), selectedCats = activeCategories();
    return `<section class="organize-page"><div class="page-heading"><div><div class="eyebrow">Planning et activités</div><h1>Organisation</h1><p>Construisez votre journée, à votre façon.</p></div><div class="heading-meta"><strong>${dayTasks.filter(t => t.done).length} / ${dayTasks.length}</strong>tâches terminées</div></div><div class="org-layout"><section><div class="org-section-head"><h2>Catégories</h2>${button('manage-categories', 'Gérer', 'button ghost small')}</div><div class="org-categories">${selectedCats.length ? selectedCats.map(c => `<div class="card category-card" data-category-id="${c.id}"><div class="category-head"><div class="category-title"><span class="subject-dot big" style="background:${safeColor(c.color)}"></span>${h(c.name)}</div><div class="category-actions"><button data-action="new-task" data-id="${c.id}" title="Ajouter une tâche" aria-label="Ajouter une tâche à ${h(c.name)}">+</button><button data-action="edit-category" data-id="${c.id}" title="Modifier la catégorie" aria-label="Modifier la catégorie">⋯</button></div></div><div class="category-drop" data-drop-category="${c.id}">${dayTasks.filter(t => t.categoryId === c.id && t.start == null).map(t => taskCard(t)).join('') || '<span class="category-empty">Glissez une tâche ici ou ajoutez-en une.</span>'}</div></div>`).join('') : `<div class="card category-card"><div class="empty">Créez une catégorie pour commencer.</div>${button('manage-categories', 'Créer une catégorie', 'button small')}</div>`}</div><div class="note" style="margin-top:16px">Sur ordinateur : clic sur le titre pour terminer, clic ailleurs pour modifier. Sur tactile : appui bref pour terminer, appui long pour modifier et déplacer.</div></section><section class="card plan-card"><div class="plan-head"><div><div class="org-section-head" style="margin:0"><h2>Planning du jour</h2></div><div class="plan-date">${h(longDate(day))}</div></div><div class="plan-nav">${button('org-prev', '‹', 'tiny-button')}${button('org-next', '›', 'tiny-button')}${button('org-today', 'Aujourd’hui', 'today-btn')}<div class="segmented" role="group" aria-label="Pas du planning">${button('step-15', '15 min', st.step === 15 ? 'selected' : '')}${button('step-30', '30 min', st.step === 30 ? 'selected' : '')}</div></div></div><div class="planning-scroll" id="planning-scroll"><div class="timeline"><div class="timeline-drop" data-drop-timeline="true">${Array.from({ length: 15 }, (_, i) => `<div class="hour-label" style="top:${i * HOUR_PX}px">${hhmm(DAY_START + i * 60)}</div>`).join('')}${dayTasks.filter(t => t.start != null).map(t => taskCard(t, true)).join('')}</div></div></div><div class="note" style="padding-top:12px">07:00–21:00 · Placement au quart d'heure · Aucun chevauchement autorisé</div></section></div></section>`;
}
function settingsView() {
    const r = st.records, pending = r.filter(x => x.dirty).length, issues = r.filter(x => x.error), notices = r.filter(x => x.notice && !x.deleted), last = st.scope ? null : null;
    const theme = pref().theme;
    return `<div class="page-heading"><div><div class="eyebrow">Personnalisation</div><h1>Paramètres</h1><p>Gérez votre espace de travail et vos données.</p></div></div><div class="settings-grid"><section class="card settings-card"><h2>Apparence</h2><p>Choisissez le thème qui vous convient.</p><div class="segmented" role="group" aria-label="Thème d'affichage">${['light', 'dark', 'system'].map((x, i) => `<button data-action="theme" data-id="${x}" class="${theme === x ? 'selected' : ''}">${['Clair', 'Sombre', 'Système'][i]}</button>`).join('')}</div><div class="motion-pref"><label for="motion-mode"><strong>Animations de l’interface sur cet appareil</strong></label><select id="motion-mode" aria-label="Mode d’animations sur cet appareil"><option value="system" ${motionMode() === 'system' ? 'selected' : ''}>Suivre le système</option><option value="force" ${motionMode() === 'force' ? 'selected' : ''}>Toujours activer</option><option value="off" ${motionMode() === 'off' ? 'selected' : ''}>Désactiver</option></select><small>Choix local à cet appareil, non synchronisé. ${matchMedia('(prefers-reduced-motion: reduce)').matches ? 'Windows ou le navigateur demande de réduire les mouvements : choisir « Toujours activer » pour afficher les animations.' : 'Le système autorise actuellement les animations.'}</small></div></section><section class="card settings-card"><h2>Fin du travail du jour</h2><p>Lors de la validation de la dernière révision prévue aujourd’hui.</p><label class="switch-row"><span><strong>Animation de réussite</strong><small>La carte rebondit avec des confettis si les animations de l’interface sont autorisées sur cet appareil.</small></span><input type="checkbox" id="completion-animation" ${pref().completionAnimation !== false ? 'checked' : ''} aria-label="Activer l’animation de réussite"></label><div class="completion-preview-row">${button('completion-preview', 'Prévisualiser sur l’accueil', 'button ghost small')}</div><label class="switch-row"><span><strong>Signal sonore</strong><small>Court son de confirmation, uniquement après une action.</small></span><input type="checkbox" id="completion-sound" ${pref().completionSound !== false ? 'checked' : ''} aria-label="Activer le signal sonore de réussite"></label><div class="completion-sound-settings"><div class="sound-file-name">${customSound?.name ? `Son personnalisé : <strong title="${h(customSound.name)}">${h(customSound.name)}</strong>` : 'Son utilisé : tonalité MemorEZ par défaut'}</div><div class="sound-actions"><label for="completion-sound-file" class="button ghost small sound-import-label">Importer un son</label><input type="file" id="completion-sound-file" class="visually-hidden" accept=".mp3,.wav,.ogg,.oga,.m4a,.mp4,.webm,audio/mpeg,audio/wav,audio/ogg,audio/mp4,audio/webm" aria-label="Choisir un fichier audio de complétion">${button('sound-preview', 'Écouter', 'button ghost small')}${customSound ? button('sound-remove', 'Utiliser le son par défaut', 'button ghost small') : ''}</div><small>Fichier MP3, WAV, OGG, M4A ou WebM (3 Mo maximum). Conservé uniquement dans ce navigateur, pour ce compte ; non transmis à Supabase.</small></div></section><section class="card settings-card"><h2>Matières</h2><div class="setting-row"><div><strong>${subjects().length} matière${subjects().length > 1 ? 's' : ''}</strong><small>${subjects().filter(s => !s.archived).length} active(s)</small><div style="margin-top:10px">${subjects().slice(0, 7).map(s => `<span class="color-preview" title="${h(s.name)}" style="background:${safeColor(s.color)}"></span>`).join('')}</div></div>${button('subjects', 'Gérer', 'button ghost small')}</div></section><section class="card settings-card"><h2>Révisions espacées</h2><div class="setting-row"><div><strong>${pref().intervals.map(i => 'J+' + i).join(' · ')}</strong><small>Ces intervalles s'appliquent aux nouvelles leçons uniquement.</small></div>${button('intervals', 'Modifier', 'button ghost small')}</div></section><section class="card settings-card"><h2>Organisation</h2><div class="setting-row"><div><strong>Catégories</strong><small>${categories().length} catégories configurées</small></div>${button('manage-categories', 'Gérer', 'button ghost small')}</div><div class="setting-row"><div><strong>Tags</strong><small>${tags().length} marqueurs personnalisés</small></div>${button('manage-tags', 'Gérer', 'button ghost small')}</div></section><section class="card settings-card"><h2>Compte</h2><div class="setting-row"><div><strong>${st.scope === 'demo' ? 'Mode Tester' : h(st.session?.user?.email || 'Compte connecté')}</strong><small>${st.scope === 'demo' ? 'Données uniquement sur cet appareil' : 'Espace personnel isolé'}</small></div>${button('signout', 'Quitter', 'button ghost small')}</div>${st.scope === 'demo' ? `<div class="setting-row"><div><strong>Réinitialiser la démonstration</strong><small>Revenir aux données fictives initiales</small></div>${button('reset-demo', 'Réinitialiser', 'button ghost small')}</div>` : `<div class="setting-row"><div><strong class="danger-zone">Supprimer mon compte</strong><small>Effacement définitif des données distantes et locales</small></div>${button('delete-account', 'Supprimer', 'button danger small')}</div>`}</section><section class="card settings-card"><h2>Synchronisation</h2>${st.scope === 'demo' ? `<p>La démonstration ne transmet jamais de données à un serveur.</p><span class="sync-status"><span class="sync-pulse"></span> Stockage local seulement</span>` : `<div class="sync-status"><span class="sync-pulse ${pending ? 'pending' : ''}"></span>${pending} modification${pending > 1 ? 's' : ''} en attente</div><p id="last-sync-label">Dernière synchronisation : <span id="last-sync-value">${h(st.lastSyncLabel || 'jamais')}</span></p><label class="switch-row sync-auto-row"><span><strong>Synchronisation automatique sur ce navigateur</strong><small>Désactivée par défaut. Ce choix n’est pas envoyé à Supabase et n’active pas les autres appareils. Envoi après les modifications et vérification régulière lorsque l’application est ouverte.</small></span><input id="auto-sync-toggle" type="checkbox" ${getAutoSync(st.scope) ? 'checked' : ''} aria-label="Activer la synchronisation automatique sur ce navigateur"></label>${button('sync', '↻ &nbsp; Synchroniser maintenant', 'button')}<p>${st.syncResult ? h(st.syncResult) : getAutoSync(st.scope) ? 'Automatique activée sur ce navigateur. La synchronisation manuelle reste disponible.' : 'Synchronisation manuelle : aucune synchronisation automatique sur cet appareil.'}</p>`}${issues.length ? `<div class="modal-section-heading">Conflits et erreurs (${issues.length})</div>${issues.map(x => `<div class="issue"><strong>${h(x.value.title || x.value.name || x.type)}</strong>${h(x.error)}<div class="actions">${x.conflict ? `${button('resolve-remote', 'Garder le serveur', 'button ghost small')} ${button('resolve-local', 'Garder mes modifications', 'button outline small')}` : `${button('issue-dismiss', 'Fermer l’avertissement', 'button ghost small')}`}</div><input type="hidden" data-issue-id="${x.id}" data-issue-type="${x.type}"></div>`).join('')}` : ''}${notices.length ? `<div class="modal-section-heading">Informations</div>${notices.map(x => `<div class="issue">${h(x.notice)} ${button('notice-dismiss', 'Compris', 'button ghost small')}<input type="hidden" data-issue-id="${x.id}" data-issue-type="${x.type}"></div>`).join('')}` : ''}</section><section class="card settings-card"><h2>Sauvegarde locale</h2><p>Exportez vos données au format JSON versionné, ou restaurez une sauvegarde existante.</p><div style="display:flex;gap:8px;flex-wrap:wrap">${button('export', 'Exporter les données', 'button ghost')}${button('import', 'Importer', 'button ghost')}</div></section><section class="card settings-card"><h2>À propos</h2><p>MemorEZ v1.4.1 · Application locale, responsive et installable. Vos modifications sont d'abord enregistrées sur cet appareil.</p><p>Le module Révisions et le planning Organisation restent entièrement indépendants.</p><div class="settings-version">Code source et documentation fournis dans le projet.</div></section></div>`;
}
function modalFrame(title, subtitle, body, large = false) {
    return `<div class="modal-backdrop" id="modal-backdrop"><section class="modal ${large ? 'large' : ''}" role="dialog" aria-modal="true" aria-labelledby="modal-title"><div class="modal-head"><div><h2 id="modal-title">${h(title)}</h2>${subtitle ? `<p>${subtitle}</p>` : ''}</div><button class="modal-close" data-action="modal-close" aria-label="Fermer">×</button></div>${body}</section></div>`;
}
function modalView() {
    const m = st.modal;
    switch (m.kind) {
        case 'day': return modalFrame(longDate(m.date), 'Échéances de révision', dayDetailView(m.date), true);
        case 'new-lesson': return modalFrame('Nouvelle leçon', 'Ajoutez une leçon et retrouvez ses prochaines révisions.', lessonForm(), false);
        case 'lesson-list': return modalFrame('Mes leçons', 'Toutes vos leçons et leur historique.', lessonListView(), true);
        case 'lesson-detail': return modalFrame('Détails de la leçon', 'Historique et suivi des révisions.', lessonDetailView(m.id), true);
        case 'lesson-edit': return modalFrame('Modifier la leçon', 'Les échéances réalisées seront conservées.', lessonForm(m.id), false);
        case 'task': return modalFrame(m.id ? 'Modifier la tâche' : 'Nouvelle tâche', 'Informations et placement dans le planning.', taskForm(m.id, m.categoryId), false);
        case 'subjects': return modalFrame('Matières', 'Référentiel commun aux deux modules.', entityManager('subject'), true);
        case 'categories': return modalFrame('Catégories', 'Organisation des tâches, indépendante des révisions.', entityManager('category'), true);
        case 'tags': return modalFrame('Tags', 'Marqueurs réservés aux tâches d’organisation.', entityManager('tag'), true);
        case 'entity': return modalFrame(m.id ? 'Modifier ' + ({ subject: 'la matière', category: 'la catégorie', tag: 'le tag' }[m.type]) : 'Créer ' + ({ subject: 'une matière', category: 'une catégorie', tag: 'un tag' }[m.type]), '', entityForm(m.type, m.id));
        case 'intervals': return modalFrame('Intervalles de révision', 'Les modifications ne changent pas les anciennes échéances.', `<form id="interval-form"><div class="field"><label for="interval-value">Intervalles J+N (entiers positifs séparés par des virgules)</label><input id="interval-value" name="intervals" value="${pref().intervals.join(', ')}" required placeholder="1, 3, 7, 30"></div><div class="form-actions">${button('modal-close', 'Annuler', 'button ghost')}<button type="submit" class="button">Enregistrer</button></div></form>`);
        case 'password-reset': return modalFrame('Définir un nouveau mot de passe', 'Le lien de récupération autorise cette opération.', `<form id="password-reset-form"><div class="field"><label>Nouveau mot de passe</label><input name="password" type="password" minlength="8" required autocomplete="new-password"></div><div class="form-actions"><button class="button" type="submit">Enregistrer le mot de passe</button></div></form>`);
        case 'backend': return modalFrame('Configurer Supabase', 'Ces informations sont publiques. Ne renseignez jamais une clé service_role.', backendForm());
        case 'import': return modalFrame('Importer une sauvegarde', 'Le fichier est vérifié avant toute modification.', importForm());
        case 'collision': return modalFrame('Créneau déjà occupé', 'Choisissez une action, aucune tâche ne sera déplacée sans votre accord.', collisionView());
        case 'tag-info': {
            const tag = find('tag', m.id);
            return modalFrame('Tag', '', `<p><span class="tag-pill" style="--tag-color:${safeColor(tag?.color)}">${h(tag?.symbol || '')}</span> ${h(tag?.name || 'Tag indisponible')}</p>`);
        }
        default: return '';
    }
}
function lessonForm(id = null) {
    const l = id ? find('lesson', id) : null;
    const date = l?.date || today();
    const intervals = l?.intervals || pref().intervals;
    return `<form id="lesson-form" data-id="${h(id || '')}"><div class="field"><label>Titre de la leçon *</label><input name="title" required maxlength="160" value="${h(l?.title || '')}" placeholder="Ex. Les équations du second degré" autofocus></div><div class="form-row"><div class="field"><label>Matière *</label><select name="subjectId" required>${options(activeSubjects().concat(l && find('subject', l.subjectId)?.archived ? [find('subject', l.subjectId)] : []), l?.subjectId, 'Choisir une matière')}</select></div><div class="field"><label>Date de la leçon *</label><input type="date" name="date" id="lesson-date" required value="${date}"></div></div><div class="field"><label>Notes (facultatif)</label><textarea name="notes" id="lesson-notes" maxlength="4000" placeholder="Résumé, chapitre, notions clés…">${h(l?.notes || '')}</textarea><div class="note-link-preview" data-preview-for="lesson-notes">${renderNotes(l?.notes || '')}</div></div><div class="modal-section-heading">Échéances prévues</div><div id="lesson-preview" class="preview-list">${intervals.map(n => `<span class="preview-chip"><strong>J+${n}</strong>${h(dayLabel(addDays(date, n), { day: 'numeric', month: 'short' }))}</span>`).join('')}</div>${l ? `<p class="note">La modification de la date recalculera uniquement les échéances non validées, après confirmation.</p>` : ''}<div class="form-actions">${button('modal-close', 'Annuler', 'button ghost')}<button class="button" type="submit">${l ? 'Enregistrer' : 'Créer la leçon'}</button></div></form>`;
}
function lessonListView() {
    const ls = lessons().sort((a, b) => b.date.localeCompare(a.date));
    return `<div class="search-row"><input id="lesson-search" placeholder="Rechercher une leçon…" value="${h(st.filter)}" aria-label="Rechercher une leçon"><select id="lesson-subject-filter" aria-label="Filtrer par matière"><option value="">Toutes les matières</option>${subjects().map(s => `<option value="${s.id}" ${st.lessonFilter === s.id ? 'selected' : ''}>${h(s.name)}</option>`).join('')}</select></div><div id="lesson-list">${ls.map(l => {
        const p = lessonProgress(l, revisions());
        return `<div class="list-row lesson-list-row" data-title="${h(l.title.toLowerCase())}" data-subject="${l.subjectId}">${matterDot(l.subjectId, true)}<button data-action="lesson-detail" data-id="${l.id}" class="list-row-main"><strong>${h(l.title)}${l.archived ? ' · Archivée' : ''}</strong><small>${h(subject(l.subjectId).name)} · ${h(dayLabel(l.date))} · ${p.done}/${p.total} révisions</small></button><button class="button ghost small" data-action="lesson-detail" data-id="${l.id}">Consulter</button></div>`;
    }).join('') || '<div class="empty">Aucune leçon enregistrée.</div>'}</div>`;
}
function lessonDetailView(id) {
    const l = find('lesson', id);
    if (!l)
        return '<div class="empty">Leçon indisponible.</div>';
    const rs = revisions().filter(r => r.lessonId === id).sort((a, b) => a.due.localeCompare(b.due));
    const p = lessonProgress(l, revisions());
    return `<div class="stat-pills"><span class="stat-pill">${matterDot(l.subjectId)} ${h(subject(l.subjectId).name)}</span><span class="stat-pill">${h(dayLabel(l.date))}</span><span class="stat-pill">${p.done}/${p.total} révisions</span>${l.archived ? '<span class="stat-pill">Archivée</span>' : ''}</div><h3 style="font-size:19px;margin:12px 0">${h(l.title)}</h3>${l.notes ? `<p style="line-height:1.6;white-space:pre-wrap;font-size:12px">${renderNotes(l.notes)}</p>` : ''}<div class="modal-section-heading">Historique des révisions</div><div class="review-list">${rs.map(r => reviewRow(r, true)).join('')}</div><div class="form-actions">${button('lesson-archive', l.archived ? 'Désarchiver' : 'Archiver', 'button ghost')}${button('lesson-edit', 'Modifier', 'button')}</div>`;
}
function taskForm(id = null, catId = null) {
    const t = id ? find('task', id) : null;
    const c = catId || t?.categoryId || activeCategories()[0]?.id;
    const day = t?.day || st.orgDay;
    const used = activeSubjects().concat(t && find('subject', t.subjectId)?.archived ? [find('subject', t.subjectId)] : []);
    return `<form id="task-form" data-id="${h(id || '')}"><div class="field"><label>Titre *</label><input name="title" maxlength="160" required value="${h(t?.title || '')}" placeholder="Ex. Exercices de maths" autofocus></div><div class="field"><label>Description</label><textarea name="description" id="task-description" maxlength="3000" placeholder="Détails facultatifs">${h(t?.description || '')}</textarea><div class="note-link-preview" data-preview-for="task-description">${renderNotes(t?.description || '')}</div></div><div class="form-row"><div class="field"><label>Matière *</label><select name="subjectId" required>${options(used, t?.subjectId)}</select></div><div class="field"><label>Catégorie *</label><select name="categoryId" required>${options(activeCategories().concat(t && find('category', t.categoryId)?.archived ? [find('category', t.categoryId)] : []), c)}</select></div></div><div class="form-row"><div class="field"><label>Journée *</label><input type="date" name="day" required value="${day}"></div><div class="field"><label>Durée (minutes) *</label><input type="number" name="duration" min="1" max="840" required value="${t?.duration || 60}"></div></div><div class="form-row"><div class="field"><label>Heure de début</label><select name="start"><option value="">Non planifiée</option>${Array.from({ length: 56 }, (_, i) => DAY_START + i * 15).map(n => `<option value="${n}" ${t?.start === n ? 'selected' : ''}>${hhmm(n)}</option>`).join('')}</select></div><div class="field"><label>État</label><select name="done"><option value="false" ${!t?.done ? 'selected' : ''}>Pas fait</option><option value="true" ${t?.done ? 'selected' : ''}>Fait</option></select></div></div><div class="modal-section-heading">Tags</div><div class="stat-pills">${tags().map(tag => `<label class="stat-pill"><input type="checkbox" name="tag" value="${tag.id}" ${(t?.tagIds || []).includes(tag.id) ? 'checked' : ''}> <span style="color:${safeColor(tag.color)}">${h(tag.symbol || '●')}</span> ${h(tag.name)}</label>`).join('') || '<span class="note">Aucun tag créé.</span>'}</div><div class="form-actions">${t ? button('task-delete', 'Supprimer', 'button danger') : ''}${t && t.start != null ? button('task-unplan', 'Déplanifier', 'button ghost') : ''}${button('modal-close', 'Annuler', 'button ghost')}<button type="submit" class="button">Enregistrer</button></div></form>`;
}
function entityManager(type) {
    const entities = type === 'subject' ? subjects() : type === 'category' ? categories() : tags();
    return `<div style="margin-bottom:12px">${button('entity-new', '+ &nbsp; Ajouter', 'button small')}</div><div>${entities.map(x => `<div class="list-row"><span class="subject-dot big" style="background:${safeColor(x.color)}"></span><div class="list-row-main"><strong>${h(x.symbol ? x.symbol + ' ' : '')}${h(x.name)} ${x.archived ? '(archivée)' : ''}</strong>${type === 'category' ? `<small>${tasks().filter(t => t.categoryId === x.id).length} tâche(s)</small>` : ''}</div><div class="list-actions">${type === 'category' ? `${button('entity-up', '↑')}${button('entity-down', '↓')}` : ''}${button('entity-edit', '✎')}${type !== 'tag' ? button('entity-archive', x.archived ? '↺' : '◫') : ''}${button('entity-delete', '×')}</div><input type="hidden" class="entity-id" value="${x.id}" data-entity-type="${type}"></div>`).join('') || '<div class="empty">Aucun élément.</div>'}</div>`;
}
function entityForm(type, id = null) {
    const x = id ? find(type, id) : null;
    return `<form id="entity-form" data-type="${type}" data-id="${h(id || '')}"><div class="field"><label>Nom *</label><input name="name" maxlength="70" required autofocus value="${h(x?.name || '')}"></div><div class="field"><label>Couleur</label><input type="color" name="color" value="${safeColor(x?.color || '#4779d8')}"></div>${type === 'tag' ? `<div class="field"><label>Symbole (facultatif)</label><select name="symbol">${['', '!', '◆', '★', '✓', '↻', '●', '✦', '▲', '⌁'].map(y => `<option value="${h(y)}" ${y === (x?.symbol || '') ? 'selected' : ''}>${y || 'Aucun symbole'}</option>`).join('')}</select></div>` : ''}<div class="form-actions">${button('modal-close', 'Annuler', 'button ghost')}<button class="button" type="submit">Enregistrer</button></div></form>`;
}
function backendForm() {
    const c = getBackend();
    return `<form id="backend-form"><div class="field"><label>URL du projet Supabase (HTTPS) *</label><input name="url" required value="${h(c.url || '')}" placeholder="https://exemple.supabase.co" autocomplete="off"></div><div class="field"><label>Clé publique (anon ou publishable) *</label><textarea name="anonKey" required placeholder="Clé publique du projet" autocomplete="off">${h(c.anonKey || '')}</textarea></div><p class="note">Le schéma SQL fourni doit être installé dans votre projet Supabase. La clé publique reste dans le navigateur ; n'insérez jamais de clé d'administration.</p><div class="form-actions">${button('modal-close', 'Annuler', 'button ghost')}<button class="button" type="submit">Enregistrer</button></div></form>`;
}
function importForm() {
    return `<form id="import-form"><div class="field"><label>Fichier JSON MemorEZ</label><input type="file" accept="application/json,.json" name="file" required></div><div class="field"><label>Mode d'importation</label><select name="mode"><option value="merge">Fusionner : mettre à jour les éléments présents dans la sauvegarde</option><option value="replace">Remplacer : supprimer les éléments locaux absents de la sauvegarde</option></select></div><p class="note">Les modifications importées seront à synchroniser manuellement si vous êtes connecté. Sauvegardez vos données actuelles avant un remplacement.</p><div class="form-actions">${button('modal-close', 'Annuler', 'button ghost')}<button class="button" type="submit">Importer</button></div></form>`;
}
function collisionView() {
    const m = st.modal;
    const moving = find('task', m.movingId), target = find('task', m.targetId), list = tasks();
    if (!moving)
        return '<p>Tâche indisponible.</p>';
    const replace = target && canReplace(list, moving, target, m.proposedStart), swap = target && canSwap(list, moving, target);
    return `<p class="note">« ${h(moving.title)} » chevauche « ${h(target?.title || 'une autre tâche')} ».</p><div class="form-actions">${button('modal-close', 'Annuler', 'button ghost')}${replace ? button('collision-replace', 'Remplacer la tâche', 'button outline') : ''}${swap ? button('collision-swap', 'Échanger les positions', 'button') : ''}</div>${!replace && !swap ? '<p class="note">Aucun remplacement ou échange sûr n’est possible à cet emplacement.</p>' : ''}`;
}
function contextView() {
    const c = st.context, t = find('task', c.id);
    if (!t)
        return '';
    return `<div class="context-menu" style="left:${clamp(c.x, 8, window.innerWidth - 230)}px;top:${clamp(c.y, 8, window.innerHeight - 330)}px"><div class="context-title">${h(t.title)}</div>${tags().length ? tags().map(tag => `<button class="menu-action" data-action="tag-toggle" data-id="${tag.id}" data-task="${t.id}"><span><span style="color:${safeColor(tag.color)}">${h(tag.symbol || '●')}</span> &nbsp; ${h(tag.name)}</span><span>${t.tagIds.includes(tag.id) ? '✓' : ''}</span></button>`).join('') : '<div class="note" style="padding:10px">Aucun tag disponible</div>'}<div class="divider"></div>${button('manage-tags', 'Gérer les tags', 'menu-action')}${button('task-context-detail', 'Modifier la tâche', 'menu-action')}</div>`;
}
function modalFormFingerprint() {
    const form = $('.modal form');
    if (!form)
        return null;
    return JSON.stringify([...new FormData(form)].map(([key, value]) => [key, value instanceof File ? value.name : value]));
}
function setModal(kind, extra = {}) {
    st.context = null;
    st.menu = false;
    st.modal = { kind, ...extra };
    render();
    st.modal.formInitial = modalFormFingerprint();
    requestAnimationFrame(() => $('.modal [autofocus]')?.focus());
}
function closeModal() {
    if (st.modal?.formInitial != null && modalFormFingerprint() !== st.modal.formInitial && !confirmAction('Des modifications non enregistrées seront perdues. Fermer cette fenêtre ?'))
        return;
    st.modal = null;
    if (st.needsReload) {
        st.needsReload = false;
        reload().catch(console.error);
    }
    else
        render();
    if (st.records.some(r => r.dirty))
        queueAutoSync();
}
function nav(screen) {
    st.screen = screen;
    st.modal = null;
    st.context = null;
    st.menu = false;
    render();
    window.scrollTo({ top: 0, behavior: 'instant' });
    if (st.needsReload) {
        st.needsReload = false;
        reload().catch(console.error);
    }
    if (st.records.some(r => r.dirty))
        queueAutoSync();
}
let audioContext = null;
let customSound = null;
let customSoundUrl = null;
let customAudio = null;
function releaseCompletionSound() {
    try {
        customAudio?.pause();
    }
    catch {
    }
    customAudio = null;
    if (customSoundUrl)
        URL.revokeObjectURL(customSoundUrl);
    customSoundUrl = null;
    customSound = null;
}
async function loadCompletionSound(scope) {
    releaseCompletionSound();
    if (!scope)
        return;
    try {
        const saved = await readCompletionSound(scope);
        if (!saved?.blob)
            return;
        customSound = saved;
        customSoundUrl = URL.createObjectURL(saved.blob);
        customAudio = new Audio(customSoundUrl);
        customAudio.preload = 'auto';
    }
    catch (error) {
        console.warn('MemorEZ : son personnalisé inaccessible.', error);
    }
}
function prepareCompletionAudio(force = false) {
    if (!force && pref().completionSound === false)
        return;
    try {
        const Audio = window.AudioContext || window.webkitAudioContext;
        if (Audio) {
            audioContext ||= new Audio();
            if (audioContext.state === 'suspended')
                audioContext.resume().catch(() => {
                });
        }
    }
    catch {
    } // Un échec de sortie audio ne doit pas interrompre une révision.
}
function playDefaultCompletionAudio() {
    if (!audioContext || audioContext.state !== 'running')
        return;
    try {
        const at = audioContext.currentTime;
        for (const [i, frequency] of [523.25, 659.25, 783.99].entries()) {
            const osc = audioContext.createOscillator(), gain = audioContext.createGain(), start = at + i * .095;
            osc.type = 'sine';
            osc.frequency.value = frequency;
            gain.gain.setValueAtTime(.0001, start);
            gain.gain.exponentialRampToValueAtTime(.065, start + .018);
            gain.gain.exponentialRampToValueAtTime(.0001, start + .20);
            osc.connect(gain);
            gain.connect(audioContext.destination);
            osc.start(start);
            osc.stop(start + .21);
        }
    }
    catch {
    }
}
async function playCompletionAudio(force = false) {
    if (!force && pref().completionSound === false)
        return;
    if (customAudio) {
        try {
            customAudio.pause();
            customAudio.currentTime = 0;
            await customAudio.play();
            return;
        }
        catch (error) {
            if (force)
                toast('Lecture impossible : format audio non pris en charge.', 'warn');
            console.warn('MemorEZ : audio personnalisé non lisible', error);
        }
    }
    prepareCompletionAudio(force);
    playDefaultCompletionAudio();
}
function celebrateToday(preview = false) {
    const animate = pref().completionAnimation !== false && mayAnimate(motionMode(), matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (animate) {
        const card = document.querySelector('[data-completion-card]');
        if (card) {
            card.querySelector('.card-confetti')?.remove();
            card.classList.remove('completion-bounce');
            void card.offsetWidth;
            const cloud = document.createElement('div');
            cloud.className = 'card-confetti';
            cloud.setAttribute('aria-hidden', 'true');
            const colors = ['#527ce1', '#55b99b', '#f6bb56', '#a68ded', '#e76e98', '#66c6d6'];
            for (let i = 0; i < 48; i++) {
                const particle = document.createElement('i');
                const angle = (2 * Math.PI * i / 48) + (i % 3) * .065;
                const distance = 95 + (i * 23 % 125);
                particle.style.setProperty('--dx', `${Math.round(Math.cos(angle) * distance)}px`);
                particle.style.setProperty('--rise', `${Math.round(-50 - Math.abs(Math.sin(angle)) * distance)}px`);
                particle.style.setProperty('--fall', `${Math.round(75 + Math.sin(angle) * distance)}px`);
                particle.style.setProperty('--angle', `${(i * 81) % 750 - 360}deg`);
                particle.style.setProperty('--delay', `${(i % 6) * 22}ms`);
                particle.style.setProperty('--paper', colors[i % colors.length]);
                cloud.append(particle);
            }
            card.append(cloud);
            // Attendre le rendu de la carte avant de lancer les confettis.
            requestAnimationFrame(() => {
                if (!card.isConnected) {
                    cloud.remove();
                    return;
                }
                card.classList.add('completion-bounce');
                cloud.classList.add('play');
            });
            setTimeout(() => {
                cloud.remove();
                card.classList.remove('completion-bounce');
            }, 2400);
        }
    }
    if (!preview)
        playCompletionAudio().catch(console.error);
}
async function toggleRevision(id) {
    const r = find('revision', id);
    if (!r)
        return;
    const lastToday = completesToday(revisions(), id, today());
    if (lastToday)
        prepareCompletionAudio();
    await write('revision', { ...r, done: !r.done, doneAt: r.done ? null : stamp() });
    if (lastToday)
        celebrateToday();
}
async function toggleTask(id) {
    const t = find('task', id);
    if (t)
        await write('task', { ...t, done: !t.done });
}
function pickEntityButton(el) {
    const row = el.closest('.list-row');
    return { id: row?.querySelector('.entity-id')?.value, type: row?.querySelector('.entity-id')?.dataset.entityType };
}
function pickIssueButton(el) {
    const row = el.closest('.issue');
    return { id: row?.querySelector('[data-issue-id]')?.dataset.issueId, type: row?.querySelector('[data-issue-type]')?.dataset.issueType };
}
// Activation locale, par compte et navigateur.
let syncTimer = null;
const AUTO_SYNC_DEBOUNCE_MS = 4500;
function autoSyncAllowed() {
    return !!st.session && st.scope?.startsWith('user:') && getAutoSync(st.scope);
}
function queueAutoSync(delay = AUTO_SYNC_DEBOUNCE_MS) {
    clearTimeout(syncTimer);
    syncTimer = null;
    if (autoSyncAllowed())
        syncTimer = setTimeout(() => {
            syncTimer = null;
            performSync(true).catch(console.error);
        }, delay);
}
async function performSync(automatic = false) {
    if (st.busy || !st.scope || st.scope === 'demo' || !st.session)
        return;
    if (automatic && (!autoSyncAllowed() || !navigator.onLine || document.visibilityState === 'hidden' || st.modal || st.context || interaction))
        return;
    const scope = st.scope;
    st.busy = true;
    try {
        const work = () => synchronize(scope);
        const result = await (navigator.locks?.request ? navigator.locks.request(`memorez-sync-${scope}`, automatic ? { ifAvailable: true, mode: 'exclusive' } : { mode: 'exclusive' }, lock => lock ? work() : null) : work());
        if (!result)
            return;
        st.syncResult = `${result.count} envoyé(s), ${result.downloaded} reçu(s), ${result.remaining} en attente${result.issues ? ' · ' + result.issues + ' incident(s)' : ''}.`;
        st.initialDownload = false;
        st.lastSyncLabel = new Date().toLocaleString('fr-FR');
        if (!automatic)
            toast('Synchronisation terminée.');
    }
    catch (e) {
        st.syncResult = `Erreur de synchronisation : ${e.message}`;
        if (!automatic)
            toast(e.message, 'error');
        console.warn('MemorEZ sync:', e.message);
    }
    finally {
        st.busy = false;
        if (st.scope === scope) {
            if (automatic && (st.modal || interaction)) {
                st.needsReload = true;
            }
            else
                await reload();
        }
    }
}
async function act(action, el) {
    const id = el.dataset.id;
    const current = st.modal;
    switch (action) {
        case 'home':
            nav('reviews');
            break;
        case 'organization':
            nav('organization');
            break;
        case 'settings':
            nav('settings');
            break;
        case 'fab-menu':
            setFloatingMenu(!st.menu);
            break;
        case 'new-lesson':
            if (!activeSubjects().length) {
                toast('Créez d’abord une matière dans les paramètres.', 'warn');
                setModal('subjects');
            }
            else
                setModal('new-lesson');
            break;
        case 'cal-prev':
            if (st.view === 'month')
                st.calDay = addMonths(st.calDay, -1);
            else {
                st.selectedDay = addDays(st.selectedDay, -7);
                st.calDay = st.selectedDay;
            }
            render();
            break;
        case 'cal-next':
            if (st.view === 'month')
                st.calDay = addMonths(st.calDay, 1);
            else {
                st.selectedDay = addDays(st.selectedDay, 7);
                st.calDay = st.selectedDay;
            }
            render();
            break;
        case 'cal-today':
            st.selectedDay = today();
            st.calDay = today();
            render();
            break;
        case 'cal-month':
            st.view = 'month';
            st.calDay = st.selectedDay;
            render();
            break;
        case 'cal-week':
            st.view = 'week';
            st.calDay = st.selectedDay;
            render();
            break;
        case 'day-open':
            st.selectedDay = el.dataset.day;
            st.calDay = el.dataset.day;
            setModal('day', { date: el.dataset.day });
            break;
        case 'revision-toggle':
            await toggleRevision(id);
            break;
        case 'overdue-toggle':
            st.overdueOpen = !st.overdueOpen;
            render();
            break;
        case 'lesson-detail':
            if (id)
                setModal('lesson-detail', { id });
            break;
        case 'lessons':
            st.filter = '';
            st.lessonFilter = '';
            setModal('lesson-list');
            break;
        case 'lesson-edit':
            setModal('lesson-edit', { id: current.id });
            break;
        case 'lesson-archive': {
            const l = find('lesson', current.id);
            if (l)
                await write('lesson', { ...l, archived: !l.archived });
            break;
        }
        case 'org-prev':
            st.orgDay = addDays(st.orgDay, -1);
            render();
            break;
        case 'org-next':
            st.orgDay = addDays(st.orgDay, 1);
            render();
            break;
        case 'org-today':
            st.orgDay = today();
            render();
            break;
        case 'step-15':
            st.step = 15;
            render();
            break;
        case 'step-30':
            st.step = 30;
            render();
            break;
        case 'new-task':
            if (!activeSubjects().length) {
                toast('Créez d’abord une matière.', 'warn');
                setModal('subjects');
            }
            else
                setModal('task', { categoryId: id });
            break;
        case 'task-context-detail':
            if (st.context)
                setModal('task', { id: st.context.id });
            break;
        case 'edit-category':
            setModal('entity', { type: 'category', id });
            break;
        case 'manage-categories':
            setModal('categories');
            break;
        case 'manage-tags':
            setModal('tags');
            break;
        case 'subjects':
            setModal('subjects');
            break;
        case 'intervals':
            setModal('intervals');
            break;
        case 'tag-info':
            setModal('tag-info', { id });
            break;
        case 'tag-toggle': {
            const t = find('task', el.dataset.task);
            if (!t)
                break;
            const tagIds = t.tagIds.includes(id) ? t.tagIds.filter(v => v !== id) : [...t.tagIds, id];
            await write('task', { ...t, tagIds });
            break;
        }
        case 'theme':
            await write('preference', { ...pref(), theme: id });
            break;
        case 'modal-close':
            closeModal();
            break;
        case 'entity-new':
            setModal('entity', { type: ({ subjects: 'subject', categories: 'category', tags: 'tag' })[current.kind] });
            break;
        case 'entity-edit': {
            const x = pickEntityButton(el);
            setModal('entity', x);
            break;
        }
        case 'entity-up':
        case 'entity-down': {
            const { id, type } = pickEntityButton(el);
            if (type !== 'category')
                break;
            const all = categories(), i = all.findIndex(x => x.id === id), j = i + (action === 'entity-up' ? -1 : 1);
            if (j < 0 || j >= all.length)
                break;
            const a = all[i], b = all[j];
            await writeBatch([{ type: 'category', value: { ...a, order: b.order } }, { type: 'category', value: { ...b, order: a.order } }]);
            break;
        }
        case 'entity-archive': {
            const { id, type } = pickEntityButton(el);
            const x = find(type, id);
            if (x)
                await write(type, { ...x, archived: !x.archived });
            break;
        }
        case 'entity-delete': {
            const { id, type } = pickEntityButton(el);
            const x = find(type, id);
            if (!x)
                break;
            const lessonCount = lessons().filter(l => l.subjectId === id).length;
            const taskCount = tasks().filter(t => type === 'subject' ? t.subjectId === id : t.categoryId === id).length;
            if (type === 'subject' && (lessonCount || taskCount)) {
                toast('Matière utilisée : archivez-la plutôt que de la supprimer.', 'warn');
                break;
            }
            if (type === 'category' && taskCount) {
                toast('Catégorie utilisée : déplacez ses tâches ou archivez-la.', 'warn');
                break;
            }
            if (!confirmAction(`Supprimer « ${x.name} » ?`))
                break;
            const changes = [];
            if (type === 'tag')
                for (const t of tasks().filter(t => t.tagIds.includes(id)))
                    changes.push({ type: 'task', value: { ...t, tagIds: t.tagIds.filter(tid => tid !== id) } });
            changes.push({ type, id, deleted: true });
            await writeBatch(changes);
            break;
        }
        case 'task-delete': {
            const t = find('task', current.id);
            if (t && confirmAction(`Supprimer définitivement « ${t.title} » ?`)) {
                await remove(st.scope, 'task', t.id);
                st.modal = null;
                await reload();
            }
            break;
        }
        case 'task-unplan': {
            const t = find('task', current.id);
            if (t) {
                await write('task', { ...t, start: null });
            }
            break;
        }
        case 'signout': {
            clearTimeout(syncTimer);
            if (st.scope !== 'demo' && st.records.some(r => r.dirty) && !confirmAction('Vous avez des modifications non synchronisées. Elles resteront stockées sur cet appareil dans votre espace de compte. Vous déconnecter ?'))
                break;
            logout();
            releaseCompletionSound();
            st.scope = null;
            st.session = null;
            st.modal = null;
            st.records = [];
            st.pref = null;
            st.data = Object.fromEntries(TYPES.map(t => [t, []]));
            st.authView = 'login';
            render();
            break;
        }
        case 'reset-demo':
            if (confirmAction('Réinitialiser la démonstration et effacer les modifications locales ?')) {
                await resetDemo();
                toast('Démonstration réinitialisée.');
                await reload();
            }
            break;
        case 'auth-login':
            st.authView = 'login';
            render();
            break;
        case 'auth-recover':
            st.authView = 'recover';
            render();
            break;
        case 'auth-register':
            st.authView = 'register';
            render();
            break;
        case 'try':
            st.scope = 'demo';
            st.session = null;
            st.screen = 'reviews';
            st.initialDownload = false;
            await seedDemo();
            await loadCompletionSound(st.scope);
            await reload();
            break;
        case 'backend-config':
            setModal('backend');
            break;
        case 'sync':
            await performSync(false);
            break;
        case 'completion-preview': {
            if (pref().completionAnimation === false) {
                toast('Activez d’abord « Animation de réussite ».', 'warn');
                break;
            }
            if (!mayAnimate(motionMode(), matchMedia('(prefers-reduced-motion: reduce)').matches)) {
                toast('Animations réduites : dans Apparence, choisissez « Toujours activer ».', 'warn');
                break;
            }
            nav('reviews');
            requestAnimationFrame(() => celebrateToday(true));
            break;
        }
        case 'sound-preview':
            prepareCompletionAudio(true);
            await playCompletionAudio(true);
            break;
        case 'sound-remove':
            await removeCompletionSound(st.scope);
            await loadCompletionSound(st.scope);
            render();
            toast('Son par défaut restauré sur cet appareil.');
            break;
        case 'issue-dismiss':
        case 'notice-dismiss': {
            const { id, type } = pickIssueButton(el), r = st.records.find(r => r.id === id && r.type === type);
            if (!r)
                break;
            await setRecordDirect({ ...r, error: action === 'issue-dismiss' ? null : r.error, notice: action === 'notice-dismiss' ? null : r.notice });
            await reload();
            break;
        }
        case 'resolve-local':
        case 'resolve-remote': {
            const { id, type } = pickIssueButton(el), r = st.records.find(r => r.id === id && r.type === type);
            if (r) {
                await resolveIssue(st.scope, r, action === 'resolve-local' ? 'local' : 'remote');
                await reload();
            }
            break;
        }
        case 'export': {
            const data = await exportScope(st.scope), blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `MemorEZ-sauvegarde-${today()}.json`;
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 30000);
            toast('Sauvegarde exportée.');
            break;
        }
        case 'import':
            setModal('import');
            break;
        case 'delete-account': {
            clearTimeout(syncTimer);
            if (st.scope === 'demo')
                break;
            if (!confirmAction('Supprimer définitivement votre compte, toutes les données distantes et toutes les données locales de ce compte sur cet appareil ? Cette opération est irréversible.'))
                break;
            if (!confirmAction('Confirmez une seconde fois la suppression définitive du compte.'))
                break;
            await deleteAccount(st.scope);
            await removeCompletionSound(st.scope);
            releaseCompletionSound();
            st.scope = null;
            st.session = null;
            st.modal = null;
            render();
            toast('Compte supprimé.');
            break;
        }
        case 'collision-replace':
        case 'collision-swap': {
            const m = st.modal, moving = find('task', m.movingId), target = find('task', m.targetId);
            if (!moving || !target)
                break;
            const all = tasks();
            let changes = [];
            if (action === 'collision-replace' && canReplace(all, moving, target, m.proposedStart)) {
                changes = [{ type: 'task', value: { ...moving, start: m.proposedStart } }, { type: 'task', value: { ...target, start: null } }];
            }
            else if (action === 'collision-swap' && canSwap(all, moving, target)) {
                changes = [{ type: 'task', value: { ...moving, start: target.start } }, { type: 'task', value: { ...target, start: moving.start } }];
            }
            else {
                toast('L’opération n’est plus possible sans chevauchement.', 'warn');
                break;
            }
            st.modal = null;
            await writeBatch(changes);
            break;
        }
    }
}
document.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-action]');
    if (!el) {
        if (st.context && !e.target.closest('.context-menu')) {
            st.context = null;
            render();
        }
        else if (st.menu && !e.target.closest('.fab-stack')) {
            setFloatingMenu(false);
        }
        return;
    }
    if (el.disabled)
        return;
    try {
        await act(el.dataset.action, el);
    }
    catch (err) {
        console.error(err);
        toast(err.message || 'Une erreur est survenue.', 'error');
    }
});
document.addEventListener('click', e => {
    if (e.target.id === 'modal-backdrop')
        closeModal();
});
document.addEventListener('keydown', async (e) => {
    if (e.key === 'Escape') {
        if (st.modal)
            closeModal();
        else if (st.context) {
            st.context = null;
            render();
        }
        else if (st.menu) {
            setFloatingMenu(false);
        }
    }
    if ((e.key === 'Enter' || e.key === ' ') && e.target.classList?.contains('task')) {
        e.preventDefault();
        const id = e.target.dataset.taskId;
        if (e.key === 'Enter')
            setModal('task', { id });
        else
            await toggleTask(id);
    }
});
document.addEventListener('input', e => {
    if (e.target.id === 'lesson-notes' || e.target.id === 'task-description') {
        const preview = document.querySelector(`[data-preview-for="${e.target.id}"]`);
        if (preview)
            preview.innerHTML = renderNotes(e.target.value);
    }
    if (e.target.id === 'lesson-date') {
        const m = st.modal, l = m.id ? find('lesson', m.id) : null;
        const a = l?.intervals || pref().intervals, preview = $('#lesson-preview');
        if (preview && e.target.value)
            preview.innerHTML = a.map(n => `<span class="preview-chip"><strong>J+${n}</strong>${h(dayLabel(addDays(e.target.value, n), { day: 'numeric', month: 'short' }))}</span>`).join('');
    }
    if (e.target.id === 'lesson-search') {
        st.filter = e.target.value;
        filterLessons();
    }
});
document.addEventListener('change', async (e) => {
    if (e.target.id === 'completion-sound-file') {
        const file = e.target.files?.[0];
        if (!file)
            return;
        try {
            await storeCompletionSound(st.scope, file);
            await loadCompletionSound(st.scope);
            render();
            toast('Son personnalisé enregistré sur cet appareil.');
        }
        catch (error) {
            console.warn(error);
            toast(error.message || 'Fichier audio non accepté.', 'error');
            e.target.value = '';
        }
        return;
    }
    if (e.target.id === 'motion-mode') {
        setMotionMode(e.target.value);
        applyMotionMode();
        render();
        return;
    }
    if (e.target.id === 'completion-animation' || e.target.id === 'completion-sound') {
        const key = e.target.id === 'completion-animation' ? 'completionAnimation' : 'completionSound';
        await write('preference', { ...pref(), [key]: e.target.checked });
        return;
    }
    if (e.target.id === 'auto-sync-toggle') {
        if (st.scope === 'demo')
            return;
        setAutoSync(st.scope, e.target.checked);
        toast(e.target.checked ? 'Synchronisation automatique activée sur ce navigateur.' : 'Synchronisation automatique désactivée sur ce navigateur.');
        if (e.target.checked)
            queueAutoSync(200);
        else
            clearTimeout(syncTimer);
        render();
        return;
    }
    if (e.target.id === 'lesson-subject-filter') {
        st.lessonFilter = e.target.value;
        filterLessons();
    }
});
function filterLessons() {
    const query = (st.filter || '').toLocaleLowerCase('fr');
    document.querySelectorAll('.lesson-list-row').forEach(row => row.hidden = !!((query && !row.dataset.title.includes(query)) || (st.lessonFilter && row.dataset.subject !== st.lessonFilter)));
}
document.addEventListener('submit', async (e) => {
    const form = e.target;
    if (!form.id)
        return;
    e.preventDefault();
    const button = form.querySelector('button[type=submit]');
    if (button?.disabled)
        return;
    if (button)
        button.disabled = true;
    try {
        await submit(form);
    }
    catch (err) {
        console.error(err);
        toast(err.message || 'Enregistrement impossible.', 'error');
    }
    finally {
        if (button?.isConnected)
            button.disabled = false;
    }
});
async function submit(form) {
    const fd = new FormData(form), get = k => String(fd.get(k) || '').trim();
    if (form.id === 'auth-form') {
        const email = get('email'), password = get('password');
        if (st.authView === 'recover') {
            await recoverPassword(email);
            st.authView = 'login';
            render();
            toast('Si un compte existe, un message de réinitialisation a été envoyé.');
            return;
        }
        if (st.authView === 'register') {
            const hasSession = await register(email, password);
            if (!hasSession) {
                st.authView = 'login';
                render();
                toast('Vérifiez votre messagerie pour confirmer votre inscription.');
                return;
            }
        }
        else
            await login(email, password);
        st.session = getSession();
        st.scope = `user:${st.session.user.id}`;
        st.lastSyncLabel = (await meta(`${st.scope}:lastSync`)) ? new Date(await meta(`${st.scope}:lastSync`)).toLocaleString('fr-FR') : 'jamais';
        st.initialDownload = (await records(st.scope)).length === 0;
        st.screen = 'reviews';
        st.modal = null;
        await loadCompletionSound(st.scope);
        await reload();
        toast('Connexion réussie.');
        queueAutoSync(1000);
        return;
    }
    if (form.id === 'password-reset-form') {
        if (!st.recoveryToken)
            throw Error('Lien de récupération absent ou expiré.');
        await updatePassword(st.recoveryToken, get('password'));
        st.recoveryToken = null;
        history.replaceState({}, '', location.pathname + location.search);
        logout();
        st.scope = null;
        st.session = null;
        st.modal = null;
        st.authView = 'login';
        releaseCompletionSound();
        render();
        toast('Mot de passe changé. Connectez-vous.');
        return;
    }
    if (form.id === 'backend-form') {
        saveBackend({ url: get('url'), anonKey: get('anonKey') });
        closeModal();
        toast('Configuration enregistrée localement.');
        return;
    }
    if (form.id === 'lesson-form') {
        const title = get('title'), subjectId = get('subjectId'), date = get('date'), notes = get('notes');
        if (!find('subject', subjectId))
            throw Error('Sélectionnez une matière valide.');
        const id = form.dataset.id, l = id ? find('lesson', id) : null;
        if (l) {
            if (l.date !== date) {
                const affected = revisions().filter(r => r.lessonId === id && !r.done);
                if (!confirmAction(`La date sera modifiée. ${affected.length} échéance(s) non validée(s) seront recalculées. Les échéances déjà réalisées conserveront leurs dates. Continuer ?`))
                    return;
            }
            const changes = [{ type: 'lesson', value: { ...l, title, subjectId, date, notes } }];
            if (l.date !== date)
                for (const r of revisions().filter(r => r.lessonId === id && !r.done))
                    changes.push({ type: 'revision', value: { ...r, due: addDays(date, r.interval) } });
            st.modal = { kind: 'lesson-detail', id };
            await writeBatch(changes);
        }
        else {
            const lnew = { id: uid(), title, subjectId, date, notes, intervals: [...pref().intervals], archived: false };
            const rs = newLessonRevisions(lnew, lnew.intervals);
            st.modal = null;
            await writeBatch([{ type: 'lesson', value: lnew }, ...rs.map(value => ({ type: 'revision', value }))]);
            toast('Leçon créée, échéances générées.');
        }
        return;
    }
    if (form.id === 'task-form') {
        const id = form.dataset.id, existing = id ? find('task', id) : null, day = get('day'), duration = Number(get('duration')), start = get('start') === '' ? null : Number(get('start'));
        if (!find('subject', get('subjectId')) || !find('category', get('categoryId')))
            throw Error('Matière ou catégorie invalide.');
        if (!Number.isInteger(duration) || duration <= 0)
            throw Error('Durée invalide.');
        if (start !== null && !inDay(start, duration))
            throw Error('La tâche dépasse les limites de 07:00–21:00.');
        const conflicts = taskConflicts(tasks(), day, start, duration, id ? [id] : []);
        if (conflicts.length)
            throw Error('Ce créneau chevauche une tâche existante.');
        const t = { ...(existing || newTask({ title: get('title'), day, categoryId: get('categoryId'), subjectId: get('subjectId'), duration })), title: get('title'), description: get('description'), subjectId: get('subjectId'), categoryId: get('categoryId'), day, duration, start, done: get('done') === 'true', tagIds: fd.getAll('tag').map(String) };
        st.modal = null;
        await write('task', t);
        toast(existing ? 'Tâche modifiée.' : 'Tâche créée.');
        return;
    }
    if (form.id === 'entity-form') {
        const type = form.dataset.type, id = form.dataset.id;
        const existing = id ? find(type, id) : null;
        if (!TYPES.includes(type) || !['subject', 'category', 'tag'].includes(type))
            throw Error('Type invalide.');
        const name = get('name'), color = get('color');
        if (!/^#[0-9a-f]{6}$/i.test(color))
            throw Error('Couleur invalide.');
        if ((type === 'subject' ? subjects() : type === 'category' ? categories() : tags()).some(x => x.name.toLowerCase() === name.toLowerCase() && x.id !== id))
            throw Error('Ce nom existe déjà.');
        const entity = { ...(existing || { id: uid(), ...(type === 'subject' ? { archived: false } : type === 'category' ? { order: categories().length, archived: false } : {}) }), name, color, ...(type === 'tag' ? { symbol: get('symbol') } : {}) };
        st.modal = { kind: type === 'subject' ? 'subjects' : type === 'category' ? 'categories' : 'tags' };
        await write(type, entity);
        return;
    }
    if (form.id === 'interval-form') {
        const raw = get('intervals').split(/[,;\s]+/).filter(Boolean);
        const nums = raw.map(x => Number(x));
        if (!validIntervals(nums))
            throw Error('Utilisez des entiers strictement positifs, sans doublons.');
        await write('preference', { ...pref(), intervals: sortIntervals(nums) });
        st.modal = null;
        render();
        toast('Intervalles mis à jour pour les prochaines leçons.');
        return;
    }
    if (form.id === 'import-form') {
        const file = fd.get('file');
        if (!(file instanceof File) || file.size > 10000000)
            throw Error('Sélectionnez un fichier JSON de moins de 10 Mo.');
        const data = JSON.parse(await file.text());
        const items = validateImport(data);
        const replace = get('mode') === 'replace';
        if (!confirmAction(`Importer ${items.length} éléments${replace ? ' et marquer les éléments absents comme supprimés' : ''} ?`))
            return;
        await importScope(st.scope, data, replace);
        st.modal = null;
        await reload();
        queueAutoSync();
        toast('Sauvegarde importée.');
        return;
    }
    throw Error('Formulaire inconnu.');
}
// Interactions planning : seuil souris, appui long tactile, drag, resize et auto-scroll.
let interaction = null;
let scrollFrame = 0;
let scrollVelocity = 0;
let scrollZone = null;
let lastZoneTime = 0;
const pointerDistance = (p, e) => Math.hypot(e.clientX - p.x, e.clientY - p.y);
function stopInteraction() {
    if (!interaction)
        return;
    clearTimeout(interaction.armTimer);
    interaction.ghost?.remove();
    interaction.preview?.remove();
    document.querySelectorAll('.dragging-origin,.drop-target').forEach(x => x.classList.remove('dragging-origin', 'drop-target'));
    interaction = null;
    cancelAnimationFrame(scrollFrame);
    scrollFrame = 0;
    scrollVelocity = 0;
    scrollZone = null;
}
function ghostStart(p) {
    p.drag = true;
    document.querySelector(`[data-task-id="${p.id}"]`)?.classList.add('dragging-origin');
    const g = document.createElement('div');
    g.className = 'drag-ghost';
    g.textContent = find('task', p.id)?.title || 'Tâche';
    document.body.append(g);
    p.ghost = g;
    const prev = document.createElement('div');
    prev.className = 'drop-preview';
    prev.hidden = true;
    p.preview = prev;
    requestScrollFrame();
}
function dragTarget(p, e) {
    const node = document.elementFromPoint(e.clientX, e.clientY), cat = node?.closest('[data-drop-category]'), line = node?.closest('[data-drop-timeline]');
    const t = find('task', p.id);
    if (!t)
        return null;
    if (cat)
        return { kind: 'category', categoryId: cat.dataset.dropCategory };
    if (line) {
        const rect = line.getBoundingClientRect();
        const origin = p.start !== null ? p.initialOffset : 20;
        const raw = DAY_START + (e.clientY - rect.top - origin) * 60 / HOUR_PX;
        const proposed = clamp(snap(raw, st.step), DAY_START, DAY_END - t.duration);
        const start = Number.isFinite(proposed) ? proposed : DAY_START;
        const collision = taskConflicts(tasks(), t.day, start, t.duration, [t.id]);
        return { kind: 'timeline', start, collision, valid: inDay(start, t.duration) };
    }
    return null;
}
function updateGhost(p, e) {
    p.ghost.style.left = e.clientX + 'px';
    p.ghost.style.top = e.clientY + 'px';
    document.querySelectorAll('.drop-target').forEach(n => n.classList.remove('drop-target'));
    const dest = dragTarget(p, e);
    p.dest = dest;
    if (dest?.kind === 'category')
        document.querySelector(`[data-drop-category="${dest.categoryId}"]`)?.classList.add('drop-target');
    if (dest?.kind === 'timeline') {
        const line = $('[data-drop-timeline]');
        if (!line)
            return;
        if (p.preview.parentElement !== line)
            line.append(p.preview);
        p.preview.hidden = false;
        p.preview.style.top = `${(dest.start - DAY_START) / 60 * HOUR_PX}px`;
        const t = find('task', p.id);
        p.preview.style.height = `${t.duration / 60 * HOUR_PX - 3}px`;
        p.preview.classList.toggle('bad', !dest.valid || !!dest.collision.length);
        p.preview.innerHTML = `<span class="drop-label">${hhmm(dest.start)}–${hhmm(dest.start + t.duration)}${dest.collision.length ? ' · Occupé' : ''}</span>`;
    }
    else if (p.preview)
        p.preview.hidden = true;
}
function requestScrollFrame() {
    if (scrollFrame)
        return;
    let previous = performance.now();
    const step = now => {
        scrollFrame = 0;
        const p = interaction;
        if (!p?.drag)
            return;
        const dt = Math.min(40, now - previous);
        previous = now;
        const scrollable = $('#planning-scroll'), r = scrollable?.getBoundingClientRect();
        let wanted = 0, zone = null;
        if (r && p.lastX >= r.left && p.lastX <= r.right && p.lastY >= r.top - 15 && p.lastY <= r.bottom + 15) {
            const edge = 50;
            if (p.lastY < r.top + edge)
                wanted = -900 * clamp((r.top + edge - p.lastY) / edge, 0, 1);
            if (p.lastY > r.bottom - edge)
                wanted = 900 * clamp((p.lastY - r.bottom + edge) / edge, 0, 1);
            if (wanted && scrollable) {
                if (wanted < 0 && scrollable.scrollTop <= 0 || wanted > 0 && scrollable.scrollTop + scrollable.clientHeight >= scrollable.scrollHeight - 1) {
                    wanted = 0;
                }
                else
                    zone = scrollable;
            }
        }
        if (!zone) {
            const edge = 38;
            if (p.lastY < edge)
                wanted = -650 * clamp((edge - p.lastY) / edge, 0, 1);
            else if (p.lastY > window.innerHeight - edge)
                wanted = 650 * clamp((p.lastY - window.innerHeight + edge) / edge, 0, 1);
            else
                wanted = 0;
            zone = wanted ? window : null;
        }
        if (zone !== scrollZone) {
            if (now - lastZoneTime < 110) {
                wanted = 0;
            }
            else {
                scrollZone = zone;
                lastZoneTime = now;
                scrollVelocity = 0;
            }
        }
        const targetVelocity = wanted;
        scrollVelocity += (targetVelocity - scrollVelocity) * clamp(dt / (wanted ? 100 : 130), 0, 1);
        if (Math.abs(scrollVelocity) > 5) {
            if (zone === window)
                window.scrollBy(0, scrollVelocity * dt / 1000);
            else if (zone)
                zone.scrollTop += scrollVelocity * dt / 1000;
        }
        if (p.lastEvent && (p.drag || p.resize)) {
            if (p.drag)
                updateGhost(p, p.lastEvent);
        }
        scrollFrame = requestAnimationFrame(step);
    };
    scrollFrame = requestAnimationFrame(step);
}
document.addEventListener('contextmenu', e => {
    const task = e.target.closest('.task');
    if (!task || st.modal || !st.scope)
        return;
    e.preventDefault();
    st.context = { id: task.dataset.taskId, x: e.clientX, y: e.clientY };
    render();
});
document.addEventListener('pointerdown', e => {
    if (e.button !== 0 || st.modal || !st.scope)
        return;
    const elem = e.target.closest('.task');
    if (!elem || e.target.closest('[data-action]'))
        return;
    const t = find('task', elem.dataset.taskId);
    if (!t)
        return;
    const r = elem.getBoundingClientRect(), resize = !!e.target.closest('[data-resize]');
    interaction = { id: t.id, pointerId: e.pointerId, pointerType: e.pointerType, x: e.clientX, y: e.clientY, lastX: e.clientX, lastY: e.clientY, start: t.start, initialDuration: t.duration, initialOffset: r.top === undefined ? 0 : e.clientY - r.top, startTime: performance.now(), resize, drag: false, scroll: false, armed: e.pointerType !== 'touch' || resize, releaseAction: e.target.closest('.task-title') ? 'toggle' : 'details', lastEvent: e, ghost: null, preview: null };
    if (e.pointerType === 'touch' && !resize) {
        interaction.armTimer = setTimeout(() => {
            if (interaction?.id === t.id && !interaction.scroll)
                interaction.armed = true;
        }, 430);
    }
    if (resize) {
        e.preventDefault();
        elem.classList.add('dragging-origin');
    }
});
document.addEventListener('pointermove', e => {
    const p = interaction;
    if (!p || p.pointerId !== e.pointerId)
        return;
    p.lastX = e.clientX;
    p.lastY = e.clientY;
    p.lastEvent = e;
    const dist = pointerDistance(p, e);
    if (p.pointerType === 'touch' && !p.armed && !p.resize) {
        if (dist > 10) {
            clearTimeout(p.armTimer);
            p.scroll = true;
            const dy = e.clientY - p.y;
            p.y = e.clientY;
            p.x = e.clientX;
            const s = e.target.closest('.planning-scroll') || $('#planning-scroll');
            if (s && s.contains(e.target))
                s.scrollTop -= dy;
            else
                window.scrollBy(0, -dy);
        }
        return;
    }
    if (p.resize) {
        const t = find('task', p.id);
        if (!t)
            return;
        let duration = clamp(snap(p.initialDuration + (e.clientY - p.y) * 60 / HOUR_PX, st.step), st.step, DAY_END - t.start);
        p.resizedDuration = duration;
        const node = document.querySelector(`[data-task-id="${p.id}"]`);
        if (node) {
            node.style.height = `${duration / 60 * HOUR_PX - 3}px`;
            node.classList.add('resize-preview');
        }
        return;
    }
    if (!p.drag && dist > 7 && p.armed) {
        ghostStart(p);
    }
    if (p.drag) {
        e.preventDefault();
        updateGhost(p, e);
    }
});
document.addEventListener('pointerup', async (e) => {
    const p = interaction;
    if (!p || p.pointerId !== e.pointerId)
        return;
    const t = find('task', p.id);
    const dest = p.dest, wasDrag = p.drag, wasResize = p.resize, wasScroll = p.scroll, wasArmed = p.armed, duration = p.resizedDuration;
    stopInteraction();
    if (!t)
        return;
    try {
        if (wasScroll)
            return;
        if (wasResize) {
            if (!duration || duration === t.duration) {
                render();
                return;
            }
            if (!inDay(t.start, duration)) {
                toast('La durée dépasse le planning.', 'warn');
                render();
                return;
            }
            const collision = taskConflicts(tasks(), t.day, t.start, duration, [t.id]);
            if (collision.length) {
                toast('Redimensionnement refusé : créneau déjà occupé.', 'warn');
                render();
                return;
            }
            await write('task', { ...t, duration });
            return;
        }
        if (wasDrag) {
            if (!dest)
                return;
            if (dest.kind === 'category') {
                if (t.start == null && t.categoryId === dest.categoryId)
                    return;
                await write('task', { ...t, start: null, categoryId: dest.categoryId });
                return;
            }
            if (dest.kind === 'timeline') {
                if (!dest.valid) {
                    toast('Placement hors des limites du planning.', 'warn');
                    return;
                }
                if (dest.collision.length === 1) {
                    setModal('collision', { movingId: t.id, targetId: dest.collision[0].id, proposedStart: dest.start });
                    return;
                }
                if (dest.collision.length > 1) {
                    toast('Placement refusé : plusieurs tâches se chevauchent.', 'warn');
                    return;
                }
                if (t.start === dest.start)
                    return;
                await write('task', { ...t, start: dest.start });
                return;
            }
            return;
        }
        if (p.pointerType === 'touch') {
            if (wasArmed && performance.now() - p.startTime >= 400)
                setModal('task', { id: p.id });
            else
                await toggleTask(p.id);
        }
        else if (p.releaseAction === 'toggle') {
            await toggleTask(p.id);
        }
        else
            setModal('task', { id: p.id });
    }
    catch (err) {
        console.error(err);
        toast(err.message || 'Modification impossible.', 'error');
        render();
    }
});
document.addEventListener('pointercancel', stopInteraction);
window.addEventListener('blur', stopInteraction);
async function boot() {
    try {
        applyMotionMode();
        const hash = new URLSearchParams(location.hash.slice(1));
        if (hash.get('type') === 'recovery' && hash.get('access_token')) {
            st.recoveryToken = hash.get('access_token');
            logout();
            st.scope = null;
            st.session = null;
            render();
            setModal('password-reset');
            return;
        }
        st.session = getSession();
        if (st.session?.user?.id) {
            st.scope = `user:${st.session.user.id}`;
            st.lastSyncLabel = (await meta(`${st.scope}:lastSync`)) ? new Date(await meta(`${st.scope}:lastSync`)).toLocaleString('fr-FR') : 'jamais';
            await loadCompletionSound(st.scope);
            await reload();
            queueAutoSync(1600);
        }
        else {
            applyTheme();
            render();
        }
        if ('serviceWorker' in navigator && location.protocol !== 'file:') {
            navigator.serviceWorker.register('./sw.js').catch(() => {
            });
        }
        matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
            if (pref().theme === 'system')
                applyTheme();
        });
    }
    catch (err) {
        console.error(err);
        root.innerHTML = `<main class="layout"><h1>Impossible d'ouvrir MemorEZ</h1><p>${h(err.message)}</p><p>Vérifiez que le stockage IndexedDB est autorisé dans votre navigateur.</p></main>`;
    }
}
// Synchronisation uniquement lorsque l’application est ouverte.
window.addEventListener('online', () => queueAutoSync(1200));
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible')
        queueAutoSync(1300);
});
window.setInterval(() => {
    if (autoSyncAllowed())
        queueAutoSync(250);
}, 120000);
boot();
