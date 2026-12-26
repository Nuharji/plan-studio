/* Plan Studio — school planner of the Studio family: today, timetable, homework, exams / deadlines and subjects.
   Same chrome and controls as the other apps (menus from MENUS with customizable shortcuts, option bar, tool rail,
   panels, status bar, settings dialog). The plan is one JSON document saved by Rust in the app's data folder
   (plan.json, previous version kept as plan.bak); in a plain browser it lives in localStorage. */
'use strict';
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const STORE = 'plan-studio.v1';
const invoke = window.__TAURI__ ? window.__TAURI__.core.invoke : null;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const uid = () => Math.random().toString(36).slice(2, 10);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/* ================= Texts ================= */
let I18N = {en: {}, de: {}}, lang = 'en';
function t(key, vars) {
  let s = (I18N[lang] && I18N[lang][key]) ?? I18N.en[key] ?? key;
  if (vars) for (const k in vars) s = s.split('{' + k + '}').join(vars[k]);
  return s;
}
const fmtKey = k => lang === 'de' ? k.replace(/Ctrl/g, 'Strg').replace(/Shift/g, 'Umschalt') : k;
async function loadTexts() {
  if (invoke) { I18N = await invoke('texts'); return; }
  const get = l => fetch(`../src-tauri/i18n/${l}.json`).then(r => r.json()).catch(() => ({}));
  I18N = {en: await get('en'), de: await get('de')};
}

/* ================= Dates (local, "YYYY-MM-DD") ================= */
const pad = n => String(n).padStart(2, '0');
const isoOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dateOf = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const today = () => isoOf(new Date());
const addDays = (iso, n) => { const d = dateOf(iso); d.setDate(d.getDate() + n); return isoOf(d); };
const dayDiff = (a, b) => Math.round((dateOf(b) - dateOf(a)) / 86400000);
const weekday = iso => (dateOf(iso).getDay() + 6) % 7;             // 0 = Monday
const validIso = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '');
const fmtDate = (iso, o = {weekday: 'short', day: 'numeric', month: 'short'}) => dateOf(iso).toLocaleDateString(lang === 'de' ? 'de-DE' : 'en-GB', o);
const dayName = (i, style = 'long') => new Date(2024, 0, 1 + i).toLocaleDateString(lang === 'de' ? 'de-DE' : 'en-GB', {weekday: style});
/* "today", "tomorrow", "in 3 days", "2 days ago" */
function relDay(iso) {
  const n = dayDiff(today(), iso);
  if (n === 0) return t('d.today');
  if (n === 1) return t('d.tomorrow');
  if (n === -1) return t('d.yesterday');
  return n > 0 ? t('d.inDays', {n}) : t('d.daysAgo', {n: -n});
}
const minutesOf = hm => { const [h, m] = String(hm || '0:0').split(':').map(Number); return h * 60 + (m || 0); };

/* ================= Plan model ================= */
const COLORS = ['#e5484d', '#f76b15', '#f5a524', '#30a46c', '#12a594', '#0ea5e9', '#3e63dd', '#8e4ec6', '#d6409f', '#a18072', '#64748b', '#1f2328'];
const DEFAULT_SUBJECTS = {
  de: [['Deutsch', 'D'], ['Mathematik', 'M'], ['Englisch', 'E'], ['Biologie', 'Bio'], ['Chemie', 'Ch'], ['Physik', 'Ph'], ['Geschichte', 'G'],
    ['Erdkunde', 'Ek'], ['Politik', 'Po'], ['Kunst', 'Ku'], ['Musik', 'Mu'], ['Sport', 'Sp'], ['Religion / Ethik', 'Re'], ['Informatik', 'If']],
  en: [['English', 'En'], ['Mathematics', 'Ma'], ['German', 'De'], ['Biology', 'Bio'], ['Chemistry', 'Ch'], ['Physics', 'Ph'], ['History', 'Hi'],
    ['Geography', 'Geo'], ['Civics', 'Ci'], ['Art', 'Art'], ['Music', 'Mu'], ['PE', 'PE'], ['Religion / Ethics', 'Re'], ['Computer Science', 'CS']]
};
const DEFAULT_PERIODS = [['07:45', '08:30'], ['08:35', '09:20'], ['09:40', '10:25'], ['10:30', '11:15'], ['11:35', '12:20'], ['12:25', '13:10'],
  ['13:40', '14:25'], ['14:30', '15:15'], ['15:20', '16:05'], ['16:10', '16:55']].map(([start, end]) => ({start, end}));
const EVENT_TYPES = ['exam', 'test', 'talk', 'deadline', 'class', 'other'];
function newPlan(l = lang) {
  return {version: 1, days: 5, periods: DEFAULT_PERIODS.slice(0, 8),
    subjects: DEFAULT_SUBJECTS[l === 'de' ? 'de' : 'en'].map(([name, short], i) => ({id: uid(), name, short, color: COLORS[i % COLORS.length], teacher: '', room: ''})),
    lessons: [], tasks: [], events: []};
}
const validPlan = p => !!p && Array.isArray(p.subjects) && Array.isArray(p.lessons) && Array.isArray(p.tasks) && Array.isArray(p.events) && Array.isArray(p.periods);
let plan = null;
const subj = id => plan.subjects.find(s => s.id === id);
/* When a lesson takes place. Terms (half-years, quarters, blocks…): a lesson can be limited to some of them, e.g. an
   elective that changes every quarter. Week types (A/B weeks): a lesson can be limited to one of them. Holidays and
   single cancelled days drop it. `date` = the day it is about (none = every lesson). */
const terms = () => plan.terms || [];
const termsOn = date => terms().filter(x => x.from <= date && date <= x.to);
const holidays = () => plan.holidays || [];
const holidayOn = date => holidays().find(x => x.from <= date && date <= x.to);
const mondayOf = iso => addDays(iso, -weekday(iso));
const holidayWeek = monday => Array.from({length: Math.min(plan.days, 5)}, (_, i) => addDays(monday, i)).every(holidayOn);
/* A/B weeks: `names` is the pattern the weeks follow (e.g. A, B — or A, A, B), counted from an anchor week (which is
   pattern place `start`); weeks that are all holidays can be left out of the count, so the rhythm continues after the
   holidays. Single weeks can be set by hand (`overrides`: Monday → name) without moving the weeks after them. */
/* mode "holidays": the week before and the week after holidays get their own type (e.g. A), all other weeks another (B). */
const byHolidays = c => !!c && c.mode === 'holidays';
const cycle = () => { const c = plan.weekCycle;
  if (!c) return null;
  if (byHolidays(c)) return c.hBefore && c.hAfter && c.hOther ? c : null;
  return (c.names || []).length > 1 && validIso(c.anchor) ? c : null; };
let wtCache = {};
/* The week types (each name once), e.g. pattern A, A, B → A, B. */
const weekNames = () => { const c = cycle(); return !c ? [] : [...new Set(byHolidays(c) ? [c.hBefore, c.hAfter, c.hOther] : c.names)]; };
/* The week type the pattern gives (without a hand-set change). */
function patternTypeOf(date) {
  const c = cycle(); if (!c) return '';
  const m = mondayOf(date), o = c.overrides && c.overrides[m];
  if (!o) return weekTypeOf(date);
  delete c.overrides[m]; delete wtCache[m];
  const p = weekTypeOf(date);
  c.overrides[m] = o; wtCache[m] = o;
  return p;
}
function weekTypeOf(date) {
  const c = cycle(); if (!c || !validIso(date)) return '';
  const m = mondayOf(date);
  if (wtCache[m] != null) return wtCache[m];
  if (c.overrides && c.overrides[m]) return (wtCache[m] = c.overrides[m]);
  if (byHolidays(c)) {
    // A school week right before / right after a week of holidays (weeks with only some days off are school weeks).
    if (!holidayWeek(m) && holidayWeek(addDays(m, 7))) return (wtCache[m] = c.hBefore);
    if (!holidayWeek(m) && holidayWeek(addDays(m, -7))) return (wtCache[m] = c.hAfter);
    return (wtCache[m] = c.hOther);
  }
  const a = mondayOf(c.anchor);
  if (Math.abs(dayDiff(a, m)) > 7 * 600) return '';
  let n = 0;
  if (m >= a) { for (let w = a; w < m; w = addDays(w, 7)) if (!(c.skipHolidays && holidayWeek(w))) n++; }
  else { for (let w = m; w < a; w = addDays(w, 7)) if (!(c.skipHolidays && holidayWeek(w))) n--; }
  const L = c.names.length;
  return (wtCache[m] = c.names[(((c.start || 0) + n) % L + L) % L]);
}
const termOk = (l, date) => !date || !(l.terms && l.terms.length) || l.terms.some(id => termsOn(date).some(x => x.id === id));
/* `strict`: also leave out holidays and days the lesson is cancelled (the timetable editor shows those). */
const lessonOn = (l, date, strict = true) => !date || (termOk(l, date) && (!l.weekType || !cycle() || l.weekType === weekTypeOf(date))
  && (!strict || (!holidayOn(date) && !(l.skip || []).includes(date))));
const lessonsAt = (day, period, date, strict = true) => strict && blockedAt(day, period) ? []
  : plan.lessons.filter(l => l.day === day && l.period === period && lessonOn(l, date, strict));
const lessonAt = (day, period, date, strict = true) => lessonsAt(day, period, date, strict)[0];
/* Days can be shorter than the others (e.g. only mornings on Saturday). */
const periodsOn = day => Math.min(plan.periods.length, (plan.dayPeriods || [])[day] || plan.periods.length);
/* Slots with no lessons at all: after a short day ends, or blocked one by one in Settings → Timetable. */
const blockedAt = (day, period) => period >= periodsOn(day) || (plan.blocked || []).includes(`${day}|${period}`);
const periodName = () => (plan.periodName || '').trim() || t('ui.period');
/* A lesson can have its own times inside its period (e.g. a shorter session). */
const timeOf = (l, p) => ({start: l.start || p.start, end: l.end || p.end});
/* The room of a lesson on a day: a change for that day, else the slot's room (for a weekly choice the offer's own room),
   else the subject's room. `changed` = a change for that day. */
function roomFor(l, date, c = choiceOn(l, date)) {
  const day = date && (l.roomOn || {})[date];
  if (day) return {room: day, changed: true};
  // A substitute subject stays in the room of the planned lesson (a room change is entered on its own).
  const s = c.planned || c.subject || {}, dr = (s.dayRooms || {})[l.day];
  // An offer of an elective area brings its own room (per weekday if set); a normal slot's own room comes first.
  const room = l.group ? dr || (c.picked ? s.room || l.room : l.room || s.room) : l.room || dr || s.room;
  return {room: room || '', changed: false};
}
const roomHtml = r => r.room ? (r.changed ? `<b class="room-changed" title="${esc(t('tt.roomChanged'))}">${esc(r.room)}</b>` : esc(r.room)) : '';
/* The period a lesson with its own times belongs to: the one it starts in (or, starting in a break, the next one);
   null when it lies outside every free period. */
function bestPeriod(l) {
  const s = minutesOf(l.start), e = l.end ? minutesOf(l.end) : s + 1;
  const i = plan.periods.findIndex((p, k) => !blockedAt(l.day, k) && minutesOf(p.end) > s && minutesOf(p.start) < Math.max(e, s + 1));
  return i < 0 ? null : i;
}
/* Lessons with own times reaching into another period of the day (shown there too). */
const spillsInto = (day, period, date) => plan.lessons.filter(l => {
  if (l.day !== day || l.period === period || !(l.start || l.end) || !lessonOn(l, date) || blockedAt(day, l.period) || !plan.periods[l.period]) return false;
  const tm = timeOf(l, plan.periods[l.period]), p = plan.periods[period];   // an own end only: from the start of its period
  return minutesOf(tm.start) < minutesOf(p.end) && minutesOf(tm.end) > minutesOf(p.start);
});
/* Elective areas: subjects in the same area form a catalog; a timetable slot of that area is chosen from it — once,
   or anew every week when the area says so (then the choice is stored per date in `picks`; "-" = not taking part). */
const groups = () => [...new Set(plan.subjects.map(s => (s.group || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
const areaOf = name => (plan.areas || {})[name] || {};
// Elective slots are chosen anew every week unless their area is set to one choice for all weeks (e.g. per quarter).
const weeklyArea = name => !!name && areaOf(name).weekly !== false;
/* A voluntary area: choosing nothing is fine — no reminder, and an unchosen slot stays quiet. */
const optionalArea = name => !!name && !!areaOf(name).optional;
const OFF = '-';
function plannedOn(l, date) {
  const p = date && l.picks && l.picks[date];
  if (p === OFF) return {off: true, subject: null, picked: true};
  if (p && subj(p)) return {subject: subj(p), picked: true};
  // In a weekly area a choice for all weeks counts only when it was set as one ("Same every week"); a fixed choice
  // also only counts in weeks its offer is given (e.g. an offer of the B weeks only).
  const s = subj(l.subject);
  if (s && weeklyArea(l.group) && !l.everyWeek) return {subject: null, picked: false};
  return {subject: s && !(l.group && s.weekType && cycle() && date && s.weekType !== weekTypeOf(date)) ? s : null, picked: false};
}
/* Substitution on one date, stored per date in `subOn`: another teacher (kind "teacher") or another subject (kind
   "subject"), each with the substitute's name if known. A substitute subject counts as the lesson of that day. */
const subOn = (l, date) => (date && (l.subOn || {})[date]) || null;
function choiceOn(l, date) {
  const c = plannedOn(l, date), v = subOn(l, date);
  if (!v || c.off) return c;
  const s = v.kind === 'subject' && subj(v.subject);
  return s ? {...c, subject: s, planned: c.subject, sub: v} : {...c, sub: v};
}
const subText = c => [t('tt.sub.' + c.sub.kind), c.sub.teacher, c.planned && c.planned !== c.subject ? t('tt.subFor', {name: c.planned.name}) : ''].filter(Boolean).join(' · ');
const subHtml = c => c.sub ? `<b class="sub-note">${esc(subText(c))}</b>` : '';
/* The offers of an area for one slot: matching the week type and offered in that slot (or everywhere). */
const offersFor = (group, day, period, date) => plan.subjects.filter(s => (s.group || '').trim() === group
  && (!s.weekType || !cycle() || s.weekType === weekTypeOf(date)) && (!(s.offered || []).length || s.offered.includes(`${day}|${period}`)));
const categoriesOf = group => [...new Set(plan.subjects.filter(s => (s.group || '').trim() === group).map(s => (s.category || '').trim()).filter(Boolean))];
/* Elective slots of the next days that still need a choice (weekly areas, or no choice at all yet). */
function openChoices(from, days) {
  const out = [];
  for (let i = 0; i < days; i++) {
    const date = addDays(from, i), w = weekday(date);
    if (w >= plan.days) continue;
    plan.periods.slice(0, periodsOn(w)).forEach((p, period) => lessonsAt(w, period, date).filter(l => l.group).forEach(l => {
      const c = choiceOn(l, date);
      if (!c.picked && !c.subject && !optionalArea(l.group)) out.push({date, day: w, period, l, p});
    }));
  }
  return out;
}
/* Area rules ("at least 1 slot a week from <category>", maybe only in some week type) that the week still misses. */
function ruleWarnings(monday) {
  const out = [];
  if (holidayWeek(monday)) return out;
  for (const g of groups()) {
    const r = areaOf(g);
    if (!(+r.min > 0) || !(r.category || '').trim() || (r.ruleWeek && r.ruleWeek !== weekTypeOf(monday))) continue;
    let n = 0;
    for (let i = 0; i < plan.days; i++) {
      const date = addDays(monday, i);
      plan.lessons.filter(l => l.day === i && l.group === g && lessonOn(l, date)).forEach(l => {
        const c = plannedOn(l, date);
        if (c.subject && (c.subject.category || '').trim().toLowerCase() === r.category.trim().toLowerCase()) n++;
      });
    }
    if (n < +r.min) out.push(t('area.ruleMissing', {area: g, n: +r.min - n, cat: r.category.trim()}));
  }
  return out;
}
/* Class sessions at changing times (dated events of type "class") — shown in the timetable and in Today. */
const classesOn = date => plan.events.filter(e => e.type === 'class' && e.date === date).sort((a, b) => (a.time || '').localeCompare(b.time || ''));
const classEnd = e => { const m = minutesOf(e.time) + (+e.minutes || 90); return `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`; };
const overlaps = (e, p) => !!e.time && minutesOf(e.time) < minutesOf(p.end) && minutesOf(e.time) + (+e.minutes || 90) > minutesOf(p.start);
/* Exams, tests, deadlines and other dates of a day (not class sessions), all-day ones first. */
const datesOn = date => plan.events.filter(e => e.type !== 'class' && e.date === date).sort((a, b) => (a.time || '').localeCompare(b.time || ''));
/* The period a date belongs to in the timetable: the period its time starts in, or without a time the first lesson
   of its subject that day (an exam is mostly written in the subject's own lesson); -1 = none. */
function periodOfDate(e, day, date) {
  if (e.time) return plan.periods.findIndex(p => minutesOf(e.time) >= minutesOf(p.start) && minutesOf(e.time) < minutesOf(p.end));
  if (!e.subject || day >= plan.days || holidayOn(date)) return -1;
  return plan.periods.findIndex((p, i) => !blockedAt(day, i) && lessonsAt(day, i, date, false)
    .some(l => !(l.skip || []).includes(date) && (choiceOn(l, date).subject || {}).id === e.subject));
}
function isoWeek(iso) {
  const d = dateOf(addDays(iso, 3 - weekday(iso))), jan4 = new Date(d.getFullYear(), 0, 4);
  return 1 + Math.round((d - jan4) / 86400000 / 7 + (weekday(isoOf(jan4)) - 3) / 7);
}
let weekStart = null;   // the Monday of the week the timetable shows (null = this week)
const shownMonday = () => weekStart || mondayOf(today());
/* The next school day (after `from`) with a lesson in this subject — the natural due date for homework. */
function nextLesson(subjectId, from = today()) {
  if (!subjectId) return addDays(from, 1);
  for (let i = 1; i <= 21; i++) {
    const d = addDays(from, i), w = weekday(d);
    if (w < plan.days && plan.lessons.some(l => l.day === w && !blockedAt(w, l.period) && lessonOn(l, d) && (choiceOn(l, d).subject || {}).id === subjectId)) return d;
    if (classesOn(d).some(e => e.subject === subjectId)) return d;
  }
  return addDays(from, 1);
}
/* Which period is running now (index), or -1. */
function currentPeriod() {
  const now = new Date(), m = now.getHours() * 60 + now.getMinutes();
  return plan.periods.findIndex(p => m >= minutesOf(p.start) && m < minutesOf(p.end));
}

/* ================= Settings, history, saving ================= */
const THEMES = ['dark', 'light', 'github', 'github-dark', 'cli', 'cli-amber', 'cli-cyan', 'cli-magenta', 'cli-white', 'midnight', 'dusk', 'graphite', 'contrast', 'sand', 'rose', 'proton', 'knowunity'];
const DEF = {keys: {}, autoHide: false, lang: 'auto', theme: 'dark', dock: true, dockTab: 'details', view: 'today', showDone: false, icsTasks: true, icsWeeks: 0, feedOn: false, filesRoot: '', aiClaude: '', aiModel: '', aiEngine: ''};
let settings = {...DEF}, sel = null, booted = false, saveT = 0, dirty = false;
const hist = {back: [], fwd: []};
const effectiveLang = () => settings.lang === 'auto' ? ((navigator.language || 'en').toLowerCase().startsWith('de') ? 'de' : 'en') : settings.lang;
function saveSettings() { try { localStorage.setItem(STORE, JSON.stringify({settings, plan: invoke ? undefined : plan})); } catch (e) {} }
/* Every change goes through here: undo step, then the plan is saved shortly after. */
function change(fn) {
  hist.back.push(JSON.stringify(plan)); if (hist.back.length > 100) hist.back.shift();
  hist.fwd = [];
  fn();
  persist(); renderAll();
}
/* The plan file: where it is (this computer, sync folder, portable) and its last change, to notice changes made on
   another computer that shares the sync folder (Rust: store.rs). */
let planFile = {stamp: 0, place: 'local', folder: ''};
async function checkOtherComputer() {
  if (!invoke || !plan || dirty || planFile.place !== 'sync') return;
  const st = await invoke('plan_stamp').catch(() => 0);
  if (!st || st === planFile.stamp) return;
  const r = await invoke('plan_load').catch(() => null);
  if (!r || dirty) return;
  let p = null; try { p = JSON.parse(r.content || 'null'); } catch (e) {}
  if (!validPlan(p)) return;
  hist.back.push(JSON.stringify(plan)); hist.fwd = [];   // undo goes back to this computer's state
  plan = p; planFile = {stamp: r.stamp, place: r.place, folder: r.folder};
  fixSel(); renderAll(); toast(t('sync.reloaded'));
}
window.addEventListener('focus', () => checkOtherComputer());
setInterval(() => checkOtherComputer(), 20000);
function persist() {
  dirty = true; updateStatus();
  clearTimeout(saveT);
  saveT = setTimeout(async () => {
    try {
      if (invoke) {
        const r = await invoke('plan_save', {content: JSON.stringify(plan), stamp: planFile.stamp || null});
        planFile.stamp = r.stamp;
        if (r.conflict) toast(t('sync.conflict', {file: r.conflict}));
      } else saveSettings();
      dirty = false;
    }
    catch (e) { toast(t('toast.saveFail', {e})); }
    updateStatus();
    pushCalendars();
  }, 400);
}

/* ================= The plan in your own calendar ================= */
/* Two ways (Settings → In my calendar): a subscription on this computer (Rust: feed.rs — Apple Calendar, Outlook,
   Thunderbird subscribe to webcal://127.0.0.1…) and the iCloud calendar "Plan Studio" (Rust: caldav.rs — also on
   iPhone / iPad). Both get the dates, open homework (if chosen) and the timetable of the next weeks (if chosen), and
   are brought up to date after every change. */
let feedUrl = '', icloud = {connected: false, user: '', last_sync: 0}, icloudBusy = false, icloudT = 0, icloudErr = '';
const calendarPayload = () => ({plan: {...plan, calendars: undefined, calCache: undefined, decks: undefined, deckFolders: undefined,
  lessonEvents: [...(settings.icsWeeks > 0 ? lessonOccurrences(settings.icsWeeks) : []), ...studyEvents()]}, lang, tasks: !!settings.icsTasks});
/* Study sessions as calendar entries (when chosen in Settings → Study). */
const studyEvents = () => !studyCfg().inCalendar ? [] : sessions().filter(x => !x.done && x.date >= today()).map(x => {
  const st = sessionStart(x), m = minutesOf(st) + x.minutes;
  return {id: `study-${x.id}`, date: x.date, start: st, end: `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`, title: t('study.calTitle', {what: sessionTitle(x)}), room: '', teacher: ''};
});
function pushCalendars(now = false) {
  if (!invoke || !plan) return;
  if (settings.feedOn && feedUrl) invoke('feed_update', calendarPayload()).catch(() => {});
  if (!icloud.connected) return;
  clearTimeout(icloudT);
  icloudT = setTimeout(syncICloud, now ? 0 : 8000);   // changes come in bursts: wait until typing stops
}
async function syncICloud(manual = false) {
  if (!icloud.connected || icloudBusy) return;
  icloudBusy = true; refreshCalSettings();
  try {
    const r = await invoke('icloud_sync', calendarPayload());
    icloudErr = ''; icloud.last_sync = Date.now();
    if (manual) toast(t('mycal.synced', {n: r.uploaded, d: r.deleted}));
  } catch (e) {
    icloudErr = String(e) === 'signin' ? t('mycal.signinFail') : t('mycal.syncFail', {e: String(e)});
    if (manual || String(e) === 'signin') toast(icloudErr);
  }
  icloudBusy = false; refreshCalSettings();
}
const refreshCalSettings = () => { if (settingsOpen && prefsSection === 'mycal') renderSettings(); };
async function startFeed() {
  try { feedUrl = await invoke('feed_start'); invoke('feed_update', calendarPayload()).catch(() => {}); }
  catch (e) { feedUrl = ''; toast(t('mycal.feedFail', {e: String(e)})); }
  refreshCalSettings();
}
async function calendarStart() {
  if (!invoke) return;
  if (settings.feedOn) await startFeed();
  icloud = await invoke('icloud_status').catch(() => icloud);
  if (icloud.connected) pushCalendars(true);
  // The timetable in the calendar moves on with the days.
  setInterval(() => pushCalendars(true), 6 * 3600 * 1000);
}
async function myCalClick(el) {
  const k = el.dataset.mycal;
  if (k === 'copy') { await invoke('clipboard_write', {text: feedUrl}).catch(() => {}); toast(t('mycal.copied')); }
  else if (k === 'open') invoke('open_url', {url: feedUrl}).catch(e => toast(String(e)));
  else if (k === 'appleid') invoke('open_url', {url: 'https://account.apple.com/account/manage'}).catch(() => {});
  else if (k === 'sync') syncICloud(true);
  else if (k === 'disconnect') {
    if (!(await ask(t('mycal.disconnectAsk')))) return;
    await invoke('icloud_disconnect').catch(() => {});
    icloud = {connected: false, user: '', last_sync: 0}; icloudErr = ''; renderSettings();
  } else if (k === 'connect') {
    const user = ($('#icUser').value || '').trim(), pass = ($('#icPass').value || '').trim();
    if (!user || !pass) return toast(t('mycal.needBoth'));
    el.disabled = true; el.textContent = t('mycal.connecting');
    try {
      await invoke('icloud_connect', {user, pass});
      icloud = await invoke('icloud_status'); icloudErr = '';
      toast(t('mycal.connected')); renderSettings(); syncICloud(true);
    } catch (e) {
      icloudErr = String(e) === 'signin' ? t('mycal.signinFail') : t('mycal.connectFail', {e: String(e)});
      renderSettings(); $('#icUser').value = user; toast(icloudErr);
    }
  }
}
function undo() { if (!hist.back.length) return; wtCache = {}; hist.fwd.push(JSON.stringify(plan)); plan = JSON.parse(hist.back.pop()); fixSel(); persist(); renderAll(); }
function redo() { if (!hist.fwd.length) return; hist.back.push(JSON.stringify(plan)); plan = JSON.parse(hist.fwd.pop()); fixSel(); persist(); renderAll(); }
function fixSel() {
  if (!sel) return;
  const list = {task: plan.tasks, event: plan.events, subject: plan.subjects, grade: grades(), deck: decks(), appt: appts()}[sel.kind];
  if (list && !list.some(x => x.id === sel.id)) sel = null;
}

/* ================= Linked calendars ================= */
/* Calendars from Google, Apple, Outlook… linked by their subscription address (.ics / webcal://). Rust downloads and
   reads them (ical.rs); their events are shown read-only in Today and the next-7-days panel. The last result is kept in
   the plan (calCache), so they also show offline. The address is secret: it is stored on this PC only. */
const CAL_COLORS = ['#3e63dd', '#30a46c', '#d6409f', '#f76b15', '#8e4ec6', '#12a594'];
const calendars = () => plan.calendars || [];
let calBusy = false;
async function refreshCalendars(only = null) {
  if (!invoke || calBusy || !calendars().length) return;
  calBusy = true;
  const from = addDays(today(), -7), to = addDays(today(), 180);
  plan.calCache = plan.calCache || {};
  for (const c of calendars().filter(c => !only || c.id === only)) {
    try {
      const r = await invoke('calendar_fetch', {url: c.url, from, to});
      plan.calCache[c.id] = {at: Date.now(), events: r.events, error: ''};
      if (!c.name && r.name) c.name = r.name;
    } catch (e) {
      plan.calCache[c.id] = {...(plan.calCache[c.id] || {events: []}), error: String(e)};
    }
  }
  calBusy = false;
  persist(); renderAll(); if (settingsOpen && prefsSection === 'calendars') renderSettings();
}
/* An event's local start date and time (UTC times are shown in local time). */
function localOf(e, which = 'start') {
  const v = e[which];
  if (e.all_day) return {date: v, time: ''};
  const d = e.utc ? new Date(v + 'Z') : new Date(v);
  return {date: isoOf(d), time: `${pad(d.getHours())}:${pad(d.getMinutes())}`};
}
/* The linked events on one day (all-day events on every day they span). */
function calEventsOn(day) {
  const out = [];
  for (const c of calendars()) {
    if (c.off) continue;
    const cache = plan.calCache && plan.calCache[c.id];
    for (const e of (cache && cache.events) || []) {
      const s = localOf(e), en = localOf(e, 'end');
      if (s.date <= day && (en.date >= day || s.date === day)) out.push({...e, cal: c, time: s.date === day ? s.time : ''});
    }
  }
  return out.sort((a, b) => (a.time || '').localeCompare(b.time || ''));
}
const calRow = e => `<div class="row" title="${esc(e.cal.name)}${e.location ? ' · ' + esc(e.location) : ''}"><span class="chip" style="background:${e.cal.color}22;color:${e.cal.color}"><i style="background:${e.cal.color}"></i>${esc(e.time || t('cal.allDay'))}</span>
  <span class="grow">${esc(e.title)}</span>${e.location ? `<span class="meta">${esc(e.location)}</span>` : ''}</div>`;

/* ================= Calendar mode ================= */
/* The second tab next to school: just a calendar. Own appointments (plan.appts: title, date [– dateTo], time – end,
   place, repeat daily / weekly / monthly / yearly [every n, weekdays, until, skipped dates], color, notes), together with the linked calendars and — when
   switched on — the school's exams and dates. */
const CAL_VIEWS = ['calMonth', 'calAgenda'];
const isCalView = v => CAL_VIEWS.includes(v);
/* Everything about learning lives in one view "Lernen" with tabs: flashcards, study plans, study help, test coach, files. */
const LEARN_TABS = [['learn', 'viewLearn', 'learnTab.cards'], ['plans', 'viewPlans', 'learnTab.plans'], ['tutor', 'viewTutor', 'learnTab.tutor'], ['coach', 'viewCoach', 'learnTab.coach'], ['files', 'viewFiles', 'learnTab.files']];
const isLearnView = v => LEARN_TABS.some(x => x[0] === v);
const learnTabsHtml = () => `<div class="seg learn-tabs">${LEARN_TABS.map(([v, act, key]) =>
  `<button class="${settings.view === v ? 'active' : ''}" data-act="${act}" title="${esc(tip(act))}">${ICONS[v]}<span>${esc(t(key))}</span></button>`).join('')}</div>`;
const inCal = () => isCalView(settings.view);
const appts = () => plan.appts || [];
const REPEATS = ['', 'daily', 'weekly', 'monthly', 'yearly'];
const APPT_COLOR = '#0ea5e9';
let calMonth = '', calDay = '';
const firstOfMonth = iso => iso.slice(0, 8) + '01';
const addMonths = (iso, n) => { const d = dateOf(firstOfMonth(iso)); d.setMonth(d.getMonth() + n); return isoOf(d); };
/* Repeat rule of an appointment: repeat daily / weekly / monthly / yearly, every `every` days / weeks / months / years,
   weekly on the weekdays `days` (0 = Monday; none chosen = the weekday of the first date), up to `until`, without the
   single dates in `skip` (occurrences deleted one by one). */
const apptEvery = a => clamp(Math.round(+a.every) || 1, 1, 99);
const apptDays = a => Array.isArray(a.days) && a.days.length ? [...a.days].sort() : validIso(a.date) ? [weekday(a.date)] : [];
/* Whether an appointment takes place on `day` (repeats follow the first date; several days only without repeat). */
function occursOn(a, day) {
  if (!validIso(a.date) || day < a.date) return false;
  if (!a.repeat) return day === a.date || (validIso(a.dateTo) && day <= a.dateTo);
  if ((validIso(a.until) && day > a.until) || (a.skip || []).includes(day)) return false;
  const n = apptEvery(a), [y, m, d] = a.date.split('-').map(Number), [y2, m2, d2] = day.split('-').map(Number);
  if (a.repeat === 'daily') return dayDiff(a.date, day) % n === 0;
  if (a.repeat === 'weekly') return apptDays(a).includes(weekday(day)) && (dayDiff(mondayOf(a.date), mondayOf(day)) / 7) % n === 0;
  if (a.repeat === 'monthly') return d === d2 && ((y2 - y) * 12 + m2 - m) % n === 0;
  if (a.repeat === 'yearly') return d === d2 && m === m2 && (y2 - y) % n === 0;
  return false;
}
/* The rule in words, e.g. "Every 2 weeks on Mon, Thu · until 31 Mar 2027". */
function apptRule(a) {
  if (!a.repeat) return '';
  const n = apptEvery(a);
  let s = n === 1 ? t('appt.rep.' + a.repeat) : t('appt.every.' + a.repeat, {n});
  if (a.repeat === 'weekly') s += ' ' + t('appt.onDays', {days: apptDays(a).map(i => dayName(i, 'short')).join(', ')});
  if (validIso(a.until)) s += ' · ' + t('appt.untilDate', {date: fmtDate(a.until, {day: 'numeric', month: 'short', year: 'numeric'})});
  return s;
}
/* The selected appointment as {kind, id, day}: `day` is the occurrence clicked (for deleting or changing just that one). */
const apptSel = el => ({kind: 'appt', id: el.dataset.appt, day: el.dataset.aday || (el.closest('[data-cday]') || {dataset: {}}).dataset.cday || calDay || ''});
/* Time shown on a day: only on the first day of an appointment over several days. */
const apptTime = (a, day) => a.time && (a.repeat || day === a.date) ? a.time + (a.end ? '–' + a.end : '') : '';
const apptsOn = day => appts().filter(a => occursOn(a, day)).sort((a, b) => (apptTime(a, day) || '').localeCompare(apptTime(b, day) || ''));
const schoolOn = day => settings.calSchool === false ? [] : plan.events.filter(e => e.type !== 'class' && e.date === day);
const apptTitle = a => a.title || t('appt.untitled');
const apptRow = (a, day) => { const c = a.color || APPT_COLOR;
  return `<div class="row${sel && sel.kind === 'appt' && sel.id === a.id ? ' sel' : ''}" data-appt="${a.id}" data-aday="${day}"><span class="chip" style="background:${c}22;color:${c}"><i style="background:${c}"></i>${esc(apptTime(a, day) || t('cal.allDay'))}</span>
    <span class="grow">${esc(apptTitle(a))}</span>${a.place ? `<span class="meta">${esc(a.place)}</span>` : ''}${a.repeat ? `<span class="badge" title="${esc(apptRule(a))}">↻</span>` : ''}</div>`; };
/* Everything on one day as rows (selected-day card, agenda). */
const dayRows = day => [...apptsOn(day).map(a => apptRow(a, day)), ...schoolOn(day).map(e => eventRow(e, false)), ...calEventsOn(day).map(calRow)];
function newAppt(date = calDay || today(), fields = {}) {
  const a = {id: uid(), title: '', date, time: '', end: '', place: '', repeat: '', color: APPT_COLOR, notes: '', ...fields};
  change(() => { plan.appts = [...appts(), a]; });
  return a;
}
function calNav(month = true) {
  const d = today();
  return `<div class="weeknav">${month ? `<button class="btn-sm" data-cmonth="-1" title="${esc(t('cal.prevMonth'))}">‹</button><button class="btn-sm" data-cmonth="0">${esc(t('d.today'))}</button>
      <button class="btn-sm" data-cmonth="1" title="${esc(t('cal.nextMonth'))}">›</button>` : ''}
      <label class="meta" style="cursor:pointer"><input type="checkbox" data-calschool${settings.calSchool === false ? '' : ' checked'}> ${esc(t('cal.showSchool'))}</label>
      ${calendars().length ? '' : `<button class="btn-sm" data-act="calendarSettings">${esc(t('cal.link'))}</button>`}</div>
    <div class="quick"><input class="field-in title-in" id="qTitle" placeholder="${esc(t('appt.ph'))}"><input type="date" id="qDate" value="${esc(calDay || d)}">
      <input type="time" id="qTime" title="${esc(t('ui.time'))}"><button class="btn-sm primary" id="qAdd">${esc(t('ui.add'))}</button></div>`;
}
function calMonthView() {
  const d = today(); if (!calDay) calDay = d; if (!calMonth) calMonth = firstOfMonth(calDay);
  const start = mondayOf(calMonth), last = addDays(addMonths(calMonth, 1), -1), weeks = Math.ceil((dayDiff(start, last) + 1) / 7);
  const MAX = 4;
  const cells = Array.from({length: weeks * 7}, (_, i) => {
    const day = addDays(start, i), hol = holidayOn(day);
    const items = [...apptsOn(day).map(a => { const c = a.color || APPT_COLOR, tm = apptTime(a, day);
        return `<span class="ev appt${sel && sel.kind === 'appt' && sel.id === a.id ? ' on' : ''}" data-appt="${a.id}" data-aday="${day}" style="border-left-color:${c}" title="${esc([apptTitle(a), tm, a.place, apptRule(a)].filter(Boolean).join(' · '))}">${tm ? `<small>${esc(a.time)}</small> ` : ''}${esc(apptTitle(a))}</span>`; }),
      ...schoolOn(day).map(e => { const s = subj(e.subject);
        return `<span class="ev ${e.type}${sel && sel.kind === 'event' && sel.id === e.id ? ' on' : ''}" data-event="${e.id}"${s ? ` style="border-left-color:${s.color}"` : ''} title="${esc([t('type.' + e.type), s && s.name, e.title, e.time].filter(Boolean).join(' · '))}">${e.time ? `<small>${esc(e.time)}</small> ` : ''}<b>${esc(t('type.' + e.type))}</b> ${esc(e.title || (s || {}).name || '')}</span>`; }),
      ...calEventsOn(day).map(e => `<span class="ev cal" style="border-left-color:${e.cal.color}" title="${esc([e.cal.name, e.title, e.time, e.location].filter(Boolean).join(' · '))}">${e.time ? `<small>${esc(e.time)}</small> ` : ''}${esc(e.title)}</span>`)];
    const cls = ['cm-d', day.slice(0, 7) !== calMonth.slice(0, 7) && 'other', day === d && 'today', day === calDay && 'on', weekday(day) > 4 && 'we'].filter(Boolean).join(' ');
    return `<div class="${cls}" data-cday="${day}"><div class="cm-n"><span>${+day.slice(8)}</span>${hol ? `<span class="cm-hol" title="${esc(hol.name)}">${esc(hol.name)}</span>` : ''}</div>
      ${items.slice(0, MAX).join('')}${items.length > MAX ? `<span class="cm-more">${esc(t('cal.more', {n: items.length - MAX}))}</span>` : ''}
      <button class="dd-add" data-appt-add="${day}" title="${esc(t('a.newAppt'))}">+</button></div>`;
  }).join('');
  const rows = dayRows(calDay);
  return `<div class="view-title"><h1>${esc(fmtDate(calMonth, {month: 'long', year: 'numeric'}))}</h1><span class="sub">${esc(t('cal.monthHint'))}</span></div>
    ${calNav()}
    <div class="cm">${Array.from({length: 7}, (_, i) => `<div class="cm-h">${esc(dayName(i, 'short'))}</div>`).join('')}${cells}</div>
    <div class="pcard" style="margin-top:16px"><h2>${esc(fmtDate(calDay, {weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'}))}<button class="btn-sm" data-appt-add="${calDay}">${esc(t('ui.add'))}</button></h2>
      ${rows.length ? rows.join('') : `<div class="empty-s">${esc(t('cal.dayEmpty'))}</div>`}</div>`;
}
function calAgendaView() {
  const d = today(); if (!calDay) calDay = d;
  const days = Array.from({length: 90}, (_, i) => addDays(d, i)).map(day => [day, dayRows(day)]).filter(([, r]) => r.length);
  return `<div class="view-title"><h1>${esc(t('view.calAgenda'))}</h1><span class="sub">${esc(t('cal.agendaHint'))}</span></div>
    ${calNav(false)}
    ${days.length ? days.map(([day, r]) => `<div class="group-h">${esc(day === d ? t('d.today') : day === addDays(d, 1) ? t('d.tomorrow') : fmtDate(day, {weekday: 'long', day: 'numeric', month: 'long'}))}</div>${r.join('')}`).join('')
      : `<div class="empty-s">${esc(t('cal.agendaEmpty'))}</div>`}`;
}
function moveCalDay(n) {
  calDay = addDays(calDay || today(), n); calMonth = firstOfMonth(calDay); renderView();
}

/* ================= Grades ================= */
/* Grades per subject, in the school's system: 1–6 with tendencies (2+ / 2−, worth ±0.3 or what the school uses),
   0–15 points or percent. Grades belong to categories (e.g. written 50 %, oral 50 %; per subject the weights can differ),
   each grade can count more or less; averages are worked out per category, then weighted. An empty grade (e.g. an exam
   not back yet) is kept but not counted. */
const SCALES = {g16: {min: 1, max: 6, best: 1}, p15: {min: 0, max: 15, best: 15}, pct: {min: 0, max: 100, best: 100}};
/* ================= Study planner ================= */
/* Exams, tests and presentations get topics to tick off and a study plan: the study time is spread over the days before
   (at most so many minutes a day, other exams included), each session after school. Sessions show in Today and the next
   7 days, can go into your calendar, and a study timer counts the minutes learned per subject. */
const STUDY_TYPES = ['exam', 'test', 'talk'];
const studyCfg = () => ({perDay: 60, chunk: 30, from: '16:00', work: 25, rest: 5, inCalendar: false, remind: true, remindAt: '17:00', remindExam: 3,
  lead: {exam: 10, test: 5, talk: 7}, total: {exam: 300, test: 120, talk: 180}, ...(plan.studyCfg || {})});
const sessions = () => plan.study || [];
const studyLog = () => plan.studyLog || [];
const eventOf = id => plan.events.find(e => e.id === id);
/* When a session on a day starts: not before the study time, and not before the last lesson of the day ends (+30 min). */
function studyTime(date) {
  const w = weekday(date), cfg = studyCfg();
  let m = minutesOf(cfg.from);
  if (w < plan.days && !holidayOn(date)) plan.periods.forEach((p, i) => { if (lessonsAt(w, i, date).length) m = Math.max(m, minutesOf(p.end) + 30); });
  classesOn(date).forEach(e => { if (e.time) m = Math.max(m, minutesOf(classEnd(e)) + 30); });
  m = Math.ceil(m / 5) * 5;
  return `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;
}
/* When a session starts: the day's study time, after the sessions before it that day. */
function sessionStart(x) {
  const before = sessions().filter(y => y.date === x.date).sort((a, b) => (eventOf(a.event) || {}).date?.localeCompare((eventOf(b.event) || {}).date || '') || 0);
  let m = minutesOf(studyTime(x.date));
  for (const y of before) { if (y === x) break; m += y.minutes; }
  return `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;
}
/* The study plan of one event: done sessions stay, the rest is spread anew over the days before it. */
function planStudy(ev) {
  const cfg = studyCfg(), total = +ev.prepMinutes || cfg.total[ev.type] || 120;
  const last = addDays(ev.date, -1), first = [today(), addDays(ev.date, -(cfg.lead[ev.type] || 7))].sort()[1];
  const keep = sessions().filter(x => x.event !== ev.id || x.done);
  let left = Math.max(0, total - keep.filter(x => x.event === ev.id).reduce((n, x) => n + x.minutes, 0));
  const days = [];
  for (let d = first; d <= last; d = addDays(d, 1)) days.push(d);
  if (!days.length || !left) return {list: keep, made: 0};
  const used = d => keep.filter(x => x.date === d && !x.done).reduce((n, x) => n + x.minutes, 0);
  const chunks = [];
  while (left > 0) { const c = Math.min(cfg.chunk, left); chunks.push(c); left -= c; }
  const topics = (ev.topics || []).filter(x => !x.done).map(x => x.text);
  const made = [];
  chunks.forEach((c, k) => {
    // Evenly over the days, the last chunks nearest to the exam; a full day hands the chunk on to the next one with room.
    let i = Math.min(days.length - 1, Math.floor((k + 0.5) * days.length / chunks.length));
    const room = d => cfg.perDay - used(d) - made.filter(x => x.date === d).reduce((n, x) => n + x.minutes, 0);
    let tries = 0;
    while (room(days[i]) < c && tries++ < days.length) i = (i + 1) % days.length;
    const topic = k === chunks.length - 1 && chunks.length > 2 ? t('study.review') : topics.length ? topics[k % topics.length] : '';
    made.push({id: uid(), event: ev.id, subject: ev.subject || '', date: days[i], minutes: c, topic, done: false, learned: 0});
  });
  return {list: [...keep, ...made].sort((a, b) => a.date.localeCompare(b.date)), made: made.length};
}
const topicProgress = ev => { const l = ev.topics || []; return l.length ? Math.round(l.filter(x => x.done).length / l.length * 100) : null; };
const sessionTitle = x => { const ev = eventOf(x.event), s = subj(x.subject);
  return [s ? s.name : '', x.topic || (ev ? ev.title || t('type.' + ev.type) : '')].filter(Boolean).join(' – '); };
function studyRow(x) {
  const ev = eventOf(x.event), s = subj(x.subject);
  return `<div class="row two-line${x.done ? ' done' : ''}" data-session="${x.id}">
    <div class="tl-main"><input type="checkbox" data-sdone="${x.id}"${x.done ? ' checked' : ''} title="${esc(t('ui.markDone'))}"><span class="grow tl-title">${esc(x.topic || t('study.prepare'))}</span>
      <span class="badge">${esc(t('study.min', {n: x.minutes}))}</span>${x.done ? '' : `<button class="btn-sm" data-timer="${x.id}" title="${esc(t('study.start'))}">▶</button>`}</div>
    <div class="tl-sub tl-indent"><b class="tl-time">${esc(sessionStart(x))}</b><span class="tl-sep">·</span>${subjDot(s)}${ev ? `<span class="tl-sep">·</span><span>${esc(t('study.for', {what: ev.title || t('type.' + ev.type), when: relDay(ev.date)}))}</span>` : ''}</div></div>`;
}
/* Minutes learned per subject from a day on (the timer writes the log). */
function learnedSince(from) {
  const m = {};
  for (const l of studyLog().filter(l => l.date >= from)) m[l.subject || ''] = (m[l.subject || ''] || 0) + l.minutes;
  return m;
}

/* ----- Study timer: work / break phases; finished work phases count for the session and the subject ----- */
let timer = null;
function startTimer(sessionId) {
  const x = sessions().find(y => y.id === sessionId); if (!x) return;
  const len = workLen(x);
  timer = {id: x.id, phase: 'work', len, left: len * 60, running: true, last: Date.now()};
  drawTimer();
}
/* How long the next work phase is: what is left of the session, split into phases of the set work time — a rest shorter
   than half a phase goes into this one (a 30-minute session is one 30-minute phase, not 25 + 5). */
function workLen(x) {
  const work = Math.max(1, +studyCfg().work || 25), left = Math.max(1, (+x.minutes || work) - (+x.learned || 0));
  return left - work < work / 2 ? left : work;
}
function stopTimer(save = true) {
  if (timer && save && timer.phase === 'work') logStudy(timer.id, Math.floor((timer.len * 60 - timer.left) / 60));
  timer = null; drawTimer();
}
function logStudy(id, minutes) {
  const x = sessions().find(y => y.id === id);
  if (!x || minutes < 1) return;
  change(() => {
    plan.studyLog = [...studyLog(), {date: today(), subject: x.subject, event: x.event, minutes}].filter(l => l.date >= addDays(today(), -400));
    x.learned = (x.learned || 0) + minutes;
    if (x.learned >= x.minutes) x.done = true;
  });
}
function beep() { try { const a = new AudioContext(), o = a.createOscillator(), g = a.createGain(); o.frequency.value = 880; o.connect(g); g.connect(a.destination); g.gain.setValueAtTime(0.15, a.currentTime); g.gain.exponentialRampToValueAtTime(0.001, a.currentTime + 0.6); o.start(); o.stop(a.currentTime + 0.6); } catch (e) {} }
setInterval(() => {
  if (!timer || !timer.running) return;
  const now = Date.now(); timer.left -= (now - timer.last) / 1000; timer.last = now;
  if (timer.left <= 0) {
    const cfg = studyCfg(); beep();
    if (timer.phase === 'work') { logStudy(timer.id, timer.len); const x = sessions().find(y => y.id === timer.id);
      if (!x || x.done) { toast(t('study.sessionDone')); timer = null; drawTimer(); return; }
      timer.phase = 'rest'; timer.left = cfg.rest * 60; toast(t('study.restNow')); }
    else { const x = sessions().find(y => y.id === timer.id);
      if (!x || x.done) { timer = null; drawTimer(); return; }
      timer.phase = 'work'; timer.len = workLen(x); timer.left = timer.len * 60; toast(t('study.workNow')); }
  }
  drawTimer();
}, 500);
function drawTimer() {
  let el = $('#studyTimer');
  if (!timer) { if (el) el.remove(); return; }
  if (!el) { el = document.createElement('div'); el.id = 'studyTimer'; el.className = 'study-timer'; document.body.append(el);
    el.addEventListener('click', e => { const b = e.target.closest('[data-tm]'); if (!b || !timer) return;
      if (b.dataset.tm === 'pause') { timer.running = !timer.running; timer.last = Date.now(); drawTimer(); } else stopTimer(); }); }
  const x = sessions().find(y => y.id === timer.id), sec = Math.max(0, Math.ceil(timer.left));
  el.className = 'study-timer ' + timer.phase;
  el.innerHTML = `<div class="st-phase">${esc(t(timer.phase === 'work' ? 'study.work' : 'study.rest'))}</div><div class="st-time">${pad(Math.floor(sec / 60))}:${pad(sec % 60)}</div>
    <div class="st-what">${esc(x ? sessionTitle(x) : '')}</div>
    <div class="st-btns"><button class="btn-sm" data-tm="pause">${esc(t(timer.running ? 'study.pause' : 'study.resume'))}</button><button class="btn-sm" data-tm="stop">${esc(t('study.stop'))}</button></div>`;
}

const gradeCfg = () => {
  const c = plan.gradeCfg || {};
  return {scale: SCALES[c.scale] ? c.scale : 'g16', plus: c.plus != null ? +c.plus : 0.3,   // plus 0: no tendencies (+ / −)
    cats: c.cats && c.cats.length ? c.cats : [{id: 'w', name: t('grade.written'), weight: 50}, {id: 'o', name: t('grade.oral'), weight: 50}],
    subjectWeights: c.subjectWeights || {}};
};
const grades = () => plan.grades || [];
/* Subjects with grades (a subject can have grades switched off, e.g. clubs or electives). */
const gradable = s => !!s && !s.noGrades;
const gradeSubjectOptions = cur => `<option value="">${esc(t('ui.noSubject'))}</option>` + plan.subjects.filter(s => gradable(s) || s.id === cur)
  .map(s => `<option value="${s.id}"${s.id === cur ? ' selected' : ''}>${esc(s.name)}</option>`).join('');
/* "2-" → 2.3, "1+" → 0.7, "2,5" / "2.5" → 2.5, "2-3" → 2.5; points and percent as numbers. null = not a grade. */
function gradeValue(str, cfg = gradeCfg()) {
  const s = String(str ?? '').trim().replace(',', '.').replace(/\s+/g, '').replace(/%$/, '').replace(/[–−]/g, '-');
  if (!s) return null;
  const sc = SCALES[cfg.scale];
  if (cfg.scale === 'g16') {
    let m = s.match(/^([1-6])-([1-6])$/);
    if (m && +m[2] === +m[1] + 1) return +m[1] + 0.5;
    m = s.match(/^([1-6])(\+{1,2}|-{1,2})?$/);
    if (m) {
      if (m[2] && !cfg.plus) return null;   // tendencies are switched off
      const k = m[2] ? (m[2][0] === '+' ? -1 : 1) * m[2].length : 0;
      return clamp(+m[1] + k * cfg.plus, 0.7, 6);
    }
  }
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const v = +s;
  return v >= sc.min - (cfg.scale === 'g16' ? 0.3 : 0) && v <= sc.max ? v : null;
}
function fmtGrade(v, cfg = gradeCfg()) {
  if (v == null || !Number.isFinite(v)) return '–';
  const n = cfg.scale === 'g16' ? v.toFixed(2) : cfg.scale === 'p15' ? v.toFixed(1) : v.toFixed(0);
  return (lang === 'de' ? n.replace('.', ',') : n) + (cfg.scale === 'pct' ? ' %' : '');
}
/* 0 = best … 1 = worst, for the colour. */
function gradeTone(v, cfg = gradeCfg()) {
  if (v == null) return '';
  const f = cfg.scale === 'g16' ? (v - 1) / 5 : cfg.scale === 'p15' ? (15 - v) / 15 : (100 - v) / 100;
  return f <= 0.2 ? 'ok' : f <= 0.5 ? '' : f <= 0.62 ? 'warn' : 'red';
}
const catWeight = (sid, cat, cfg = gradeCfg()) => { const o = (cfg.subjectWeights[sid] || {})[cat.id]; return o != null && o !== '' ? +o : +cat.weight || 0; };
const catOf = (g, cfg = gradeCfg()) => cfg.cats.find(c => c.id === g.cat) || cfg.cats[0];
/* The grades counted now (the term filter of the grades view). */
function gradesIn(sid, termId = settings.gradeTerm || '') {
  const tm = terms().find(x => x.id === termId);
  return grades().filter(g => g.subject === sid && (!tm || (validIso(g.date) && tm.from <= g.date && g.date <= tm.to)));
}
/* Average of a subject: per category (each grade by its own weight), then the categories by their weights. */
function subjectAverage(sid, list = gradesIn(sid), cfg = gradeCfg()) {
  let sum = 0, wsum = 0, n = 0;
  const per = cfg.cats.map(cat => {
    let s2 = 0, w2 = 0;
    for (const g of list.filter(g => catOf(g, cfg).id === cat.id)) {
      const v = gradeValue(g.value, cfg); if (v == null) continue;
      const w = +g.weight || 1; s2 += v * w; w2 += w; n++;
    }
    const avg = w2 ? s2 / w2 : null, cw = catWeight(sid, cat, cfg);
    if (avg != null && cw > 0) { sum += avg * cw; wsum += cw; }
    return {cat, avg, sum: s2, w: w2, weight: cw};
  });
  return {avg: wsum ? sum / wsum : null, n, per};
}
/* The grade needed in the next test of a category (counting once) to reach `target`; null when impossible. */
function neededGrade(sid, catId, target, cfg = gradeCfg()) {
  const a = subjectAverage(sid, gradesIn(sid), cfg), p = a.per.find(x => x.cat.id === catId);
  if (!p || !(p.weight > 0) || !Number.isFinite(target)) return null;
  const others = a.per.filter(x => x !== p && x.avg != null && x.weight > 0);
  const W = others.reduce((s, x) => s + x.weight, 0) + p.weight, O = others.reduce((s, x) => s + x.avg * x.weight, 0);
  const catAvgNeeded = (target * W - O) / p.weight;
  return catAvgNeeded * (p.w + 1) - p.sum;
}

/* ================= Rendering ================= */
const chip = s => s ? `<span class="chip" style="background:${s.color}22;color:${s.color}"><i style="background:${s.color}"></i>${esc(s.name)}</span>` : '';
const typeBadge = ty => `<span class="badge">${esc(t('type.' + ty))}</span>`;
const openSlot = g => `<span class="chip slot">${esc(g)}</span>`;
function dueBadge(iso, done) {
  if (!validIso(iso)) return '';
  const n = dayDiff(today(), iso), cls = done ? '' : n < 0 ? ' red' : n <= 1 ? ' warn' : '';
  return `<span class="badge${cls}" title="${esc(fmtDate(iso, {weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'}))}">${esc(relDay(iso))}</span>`;
}
/* Narrow places (the cards of Today, the next 7 days): the title on its own line, the details small below it. */
const subjDot = s => s ? `<span class="tl-subj" style="color:${s.color}"><i style="background:${s.color}"></i>${esc(s.name)}</span>` : '';
function taskRow(x, compact = false) {
  if (compact === true) {
    const s = subj(x.subject);
    return `<div class="row two-line${x.done ? ' done' : ''}${sel && sel.kind === 'task' && sel.id === x.id ? ' sel' : ''}" data-task="${x.id}">
      <div class="tl-main"><input type="checkbox" data-done="${x.id}"${x.done ? ' checked' : ''} title="${esc(t('ui.markDone'))}"><span class="grow tl-title">${esc(x.title)}</span>${dueBadge(x.due, x.done)}</div>
      ${s ? `<div class="tl-sub tl-indent">${subjDot(s)}</div>` : ''}</div>`;
  }
  return `<div class="row${x.done ? ' done' : ''}${sel && sel.kind === 'task' && sel.id === x.id ? ' sel' : ''}" data-task="${x.id}">
    <input type="checkbox" data-done="${x.id}"${x.done ? ' checked' : ''} title="${esc(t('ui.markDone'))}">${chip(subj(x.subject))}
    <span class="grow">${esc(x.title)}</span>${dueBadge(x.due, x.done)}</div>`;
}
function eventRow(e, withDate = true) {
  if (!withDate) {
    const s = subj(e.subject);
    const parts = [`<span class="tl-type ${e.type}">${esc(t('type.' + e.type))}</span>`, subjDot(s),
      validIso(e.date) ? `<span>${esc(fmtDate(e.date))}${e.time ? ' · ' + esc(e.time) : ''}</span>` : ''].filter(Boolean);
    return `<div class="row two-line${sel && sel.kind === 'event' && sel.id === e.id ? ' sel' : ''}" data-event="${e.id}">
      <div class="tl-main"><span class="grow tl-title">${esc(e.title || (s || {}).name || t('type.' + e.type))}</span>${validIso(e.date) ? dueBadge(e.date, dayDiff(today(), e.date) < 0) : ''}</div>
      <div class="tl-sub">${parts.join('<span class="tl-sep">·</span>')}</div></div>`;
  }
  return `<div class="row${sel && sel.kind === 'event' && sel.id === e.id ? ' sel' : ''}" data-event="${e.id}">
    ${typeBadge(e.type)}${chip(subj(e.subject))}<span class="grow">${esc(e.title)}</span>
    ${withDate && validIso(e.date) ? `<span class="meta">${esc(fmtDate(e.date))}${e.time ? ' · ' + esc(e.time) : ''}</span>` : ''}${validIso(e.date) ? dueBadge(e.date, dayDiff(today(), e.date) < 0) : ''}</div>`;
}
const VIEWS = {
  files() { return Files.view(); },
  coach() { return Coach.view(); },
  tutor() { return Tutor.view(); },
  calMonth() { return calMonthView(); },
  calAgenda() { return calAgendaView(); },
  today() {
    const d = today(), w = weekday(d), now = currentPeriod();
    const hol = holidayOn(d);
    const lessons = w < plan.days ? plan.periods.slice(0, periodsOn(w)).flatMap((p, i) => lessonsAt(w, i, d)
      .filter(l => !(optionalArea(l.group) && !choiceOn(l, d).subject)).map(l => [i, p, l])) : [];
    const items = [...lessons.map(([i, p, l]) => { const c = choiceOn(l, d), tm = timeOf(l, p);
        return {at: minutesOf(tm.start), html: `<div class="row${i === now ? ' now' : ''}" data-goto="${d}|${w}|${i}"><span class="lesson-no">${i + 1}</span><span class="lesson-time">${esc(tm.start)}–${esc(tm.end)}</span>
            ${c.subject ? chip(c.subject) : l.group ? openSlot(l.group) : ''}<span class="grow meta">${c.off ? esc(t('tt.off')) : !c.subject && l.group ? esc(t('tt.notChosen')) : [roomHtml(roomFor(l, d, c)), subHtml(c)].filter(Boolean).join(' · ')}</span></div>`}; }),
      ...classesOn(d).map(e => ({at: minutesOf(e.time), html: `<div class="row${sel && sel.kind === 'event' && sel.id === e.id ? ' sel' : ''}" data-event="${e.id}"><span class="lesson-no">•</span>
            <span class="lesson-time">${e.time ? esc(e.time) + '–' + esc(classEnd(e)) : esc(t('cal.allDay'))}</span>${chip(subj(e.subject))}<span class="grow">${esc(e.title)}</span>${e.room ? `<span class="meta">${esc(e.room)}</span>` : ''}</div>`}))]
      .sort((a, b) => a.at - b.at);
    const open = plan.tasks.filter(x => !x.done);
    const overdue = open.filter(x => validIso(x.due) && x.due < d), soon = open.filter(x => validIso(x.due) && x.due >= d && dayDiff(d, x.due) <= 7);
    const nextEvents = plan.events.filter(e => e.type !== 'class' && validIso(e.date) && e.date >= d && dayDiff(d, e.date) <= 30).sort((a, b) => a.date.localeCompare(b.date));
    const byDue = (a, b) => (a.due || '').localeCompare(b.due || '');
    return `<div class="view-title"><h1>${esc(fmtDate(d, {weekday: 'long', day: 'numeric', month: 'long'}))}</h1><span class="sub">${esc(t('ui.todayHint'))}</span></div>
      <div class="cards">
        <div class="pcard"><h2>${esc(t('ui.lessonsToday'))}<button class="btn-sm" data-act="viewWeek">${esc(t('a.viewWeek'))}</button></h2>
          ${items.length ? items.map(x => x.html).join('')
            : `<div class="empty-s">${esc(hol ? t('tt.holiday', {name: hol.name}) : w >= plan.days ? t('ui.noSchool') : plan.lessons.length ? t('ui.noLessons') : t('ui.setupTimetable'))}</div>`}</div>
        ${(() => {
          const open = openChoices(d, 7), warn = ruleWarnings(mondayOf(d));
          if (!open.length && !warn.length) return '';
          return `<div class="pcard"><h2>${esc(t('area.card'))}</h2>${warn.map(x => `<div class="row warn-row">${esc(x)}</div>`).join('')}
            ${open.map(o => { const dl = areaOf(o.l.group).deadline, late = dl && (o.date < d || (o.date === d && minutesOf(dl) <= new Date().getHours() * 60 + new Date().getMinutes()));
              const tm = timeOf(o.l, o.p);
              return `<div class="row" data-goto="${o.date}|${o.day}|${o.period}">${openSlot(o.l.group)}<span class="grow">${esc(o.date === d ? t('d.today') : o.date === addDays(d, 1) ? t('d.tomorrow') : fmtDate(o.date))} · ${esc(tm.start)}</span>
                ${dl ? `<span class="badge${late ? ' red' : o.date === d ? ' warn' : ''}">${esc(t('area.until', {time: dl}))}</span>` : ''}</div>`; }).join('')}</div>`;
        })()}
        ${(() => {
          const todayS = sessions().filter(x => x.date === d).sort((a, b) => sessionStart(a).localeCompare(sessionStart(b))), late = sessions().filter(x => !x.done && x.date < d && x.date >= addDays(d, -3));
          const week = learnedSince(mondayOf(d)), total = Object.values(week).reduce((a, b) => a + b, 0);
          if (!todayS.length && !late.length && !total) return '';
          return `<div class="pcard"><h2>${esc(t('study.today'))}</h2>
            ${late.length ? `<div class="group-h red">${esc(t('study.late'))}</div>${late.map(studyRow).join('')}` : ''}
            ${todayS.length ? todayS.map(studyRow).join('') : `<div class="empty-s">${esc(t('study.nothingToday'))}</div>`}
            ${total ? `<div class="group-h">${esc(t('study.week', {n: total}))}</div><div class="study-bars">${Object.entries(week).sort((a, b) => b[1] - a[1]).map(([sid, n]) => { const s = subj(sid) || {name: t('ui.noSubject'), color: '#888'};
              return `<div class="sb-row"><span class="sb-name">${esc(s.name)}</span><span class="sb-bar"><i style="width:${Math.round(n / Math.max(...Object.values(week)) * 100)}%;background:${s.color}"></i></span><span class="meta">${esc(t('study.min', {n}))}</span></div>`; }).join('')}</div>` : ''}</div>`;
        })()}
        ${Tutor.todayCard()}
        ${learnCard(d)}
        ${AI.card(d)}
        <div class="pcard"><h2>${esc(t('ui.homework'))}<button class="btn-sm" data-act="newTask">${esc(t('ui.add'))}</button></h2>
          ${overdue.length ? `<div class="group-h red">${esc(t('g.overdue'))}</div>${overdue.sort(byDue).map(x => taskRow(x, true)).join('')}` : ''}
          ${soon.length ? soon.sort(byDue).map(x => taskRow(x, true)).join('') : overdue.length ? '' : `<div class="empty-s">${esc(t('ui.noHomework'))}</div>`}</div>
        <div class="pcard"><h2>${esc(t('ui.nextDates'))}<button class="btn-sm" data-act="newEvent">${esc(t('ui.add'))}</button></h2>
          ${nextEvents.length ? nextEvents.map(e => eventRow(e, false)).join('') : `<div class="empty-s">${esc(t('ui.noDates'))}</div>`}</div>
        <div class="pcard"><h2>${esc(t('cal.card'))}<button class="btn-sm" data-act="calendarSettings">${esc(t(calendars().length ? 'cal.manage' : 'cal.link'))}</button></h2>
          ${calendars().length || appts().length ? (() => {
            const days = Array.from({length: 7}, (_, i) => addDays(d, i)).map(day => [day, [...apptsOn(day).map(a => apptRow(a, day)), ...calEventsOn(day).map(calRow)]]).filter(([, l]) => l.length);
            return days.length ? days.map(([day, l]) => `<div class="group-h">${esc(day === d ? t('d.today') : day === addDays(d, 1) ? t('d.tomorrow') : fmtDate(day, {weekday: 'long', day: 'numeric', month: 'short'}))}</div>${l.join('')}`).join('')
              : `<div class="empty-s">${esc(t('cal.nothing'))}</div>`;
          })() : `<div class="empty-s">${esc(t('cal.intro'))}</div>`}</div>
      </div>`;
  },
  week() {
    const d = today(), now = currentPeriod(), ws = shownMonday();
    const dates = Array.from({length: plan.days}, (_, i) => addDays(ws, i));
    const termNames = [...new Set(dates.flatMap(x => termsOn(x).map(y => y.name)))];
    const range = `${fmtDate(dates[0], {day: 'numeric', month: 'short'})} – ${fmtDate(dates[dates.length - 1], {day: 'numeric', month: 'short', year: 'numeric'})}`;
    let h = `<div class="view-title"><h1>${esc(t('a.viewWeek'))}</h1><span class="sub">${esc(t('ui.weekHint'))}</span></div>
      <div class="weeknav"><button class="btn-sm" data-week="-1" title="${esc(t('tt.prevWeek'))}">‹</button><button class="btn-sm" data-week="0"${ws === mondayOf(d) ? ' disabled' : ''}>${esc(t('tt.thisWeek'))}</button>
        <button class="btn-sm" data-week="1" title="${esc(t('tt.nextWeek'))}">›</button><b>${esc(t('tt.week', {n: isoWeek(ws)}))}</b><span class="meta">${esc(range)}</span>
        ${cycle() ? (() => { const own = (cycle().overrides || {})[ws], auto = patternTypeOf(ws);
          return `<select class="wt-sel${own ? ' own' : ''}" data-wt title="${esc(t('tt.wtHint'))}"><option value="">${esc(t('tt.wtAuto', {name: auto}))}</option>${weekNames().map(n => `<option value="${esc(n)}"${own === n ? ' selected' : ''}>${esc(t('tt.wtOnly', {name: n}))}</option>`).join('')}</select>`; })() : ''}
        ${termNames.map(n => `<span class="badge">${esc(n)}</span>`).join('')}
        ${[...new Set(dates.map(holidayOn).filter(Boolean))].map(x => `<span class="badge warn">${esc(x.name)}</span>`).join('')}
        ${ruleWarnings(ws).map(x => `<span class="badge red">${esc(x)}</span>`).join('')}</div>
      <table class="tt"><tr><th></th>${dates.map((x, i) => `<th class="${x === d ? 'today' : ''}">${esc(dayName(i))}<span class="dt">${esc(holidayOn(x) ? holidayOn(x).name : fmtDate(x, {day: 'numeric', month: 'numeric'}))}</span></th>`).join('')}</tr>`;
    // The dates of each day (exams, tests, deadlines …, and the events of linked calendars) in a row of their own.
    const dateLabel = e => e.title || (subj(e.subject) || {}).name || '';
    h += `<tr class="dates-row"><td class="p"><b>${esc(t('tt.dates'))}</b></td>${dates.map(x => `<td class="dd${x === d ? ' today' : ''}">${datesOn(x).map(e => { const s = subj(e.subject);
        return `<span class="ev dt ${e.type}${sel && sel.kind === 'event' && sel.id === e.id ? ' on' : ''}" data-event="${e.id}"${s ? ` style="border-left-color:${s.color}"` : ''} title="${esc([t('type.' + e.type), s && s.name, e.title, e.time].filter(Boolean).join(' · '))}">${e.time ? `<small>${esc(e.time)}</small> ` : ''}<b>${esc(t('type.' + e.type))}</b> ${esc(dateLabel(e))}</span>`; }).join('')}
      ${calEventsOn(x).map(e => `<span class="ev cal" style="border-left-color:${e.cal.color}" title="${esc([e.cal.name, e.location].filter(Boolean).join(' · '))}">${e.time ? `<small>${esc(e.time)}</small> ` : ''}${esc(e.title)}</span>`).join('')}
      <button class="dd-add" data-date-add="${x}" title="${esc(t('tt.addDate', {date: fmtDate(x)}))}">+</button></td>`).join('')}</tr>`;
    const placed = new Set();
    // Rows: the periods, and between two periods a gap as high as the break is long (5 minutes thin, lunch wider).
    const rows = [];
    plan.periods.forEach((p, i) => {
      rows.push({i, p});
      const next = plan.periods[i + 1], gap = next ? minutesOf(next.start) - minutesOf(p.end) : 0;
      if (gap > 0) rows.push({gap});
    });
    const rowOf = i => rows.findIndex(r => r.i === i);
    // A course with its own times stretches over the further periods it reaches into, when they are free that day.
    const covered = new Set(), spans = {};
    dates.forEach((date, day) => {
      if (holidayOn(date)) return;
      plan.periods.forEach((p, i) => {
        if (blockedAt(day, i) || covered.has(`${day}|${rowOf(i)}`)) return;
        const live = lessonsAt(day, i, date, false).filter(l => !(l.skip || []).includes(date));
        if (live.length !== 1 || !(live[0].start || live[0].end)) return;
        const end = minutesOf(timeOf(live[0], p).end);
        let last = i;
        for (let k = i + 1; k < plan.periods.length && minutesOf(plan.periods[k].start) < end; k++) {
          const q = plan.periods[k];
          if (blockedAt(day, k) || lessonsAt(day, k, date, false).length || classesOn(date).some(e => overlaps(e, q))) { last = i; break; }
          last = k;
        }
        if (last > i) {
          const r0 = rowOf(i), r1 = rowOf(last);
          spans[`${day}|${i}`] = r1 - r0 + 1;
          for (let r = r0 + 1; r <= r1; r++) covered.add(`${day}|${r}`);
        }
      });
    });
    rows.forEach((row, r) => {
      if (row.gap != null) {
        h += `<tr class="brk" style="height:${Math.round(clamp(row.gap * 0.35, 2, 40))}px"><td></td>${dates.map((_, day) => covered.has(`${day}|${r}`) ? '' : '<td></td>').join('')}</tr>`;
        return;
      }
      const {i, p} = row;
      h += `<tr><td class="p"><b>${i + 1}.</b>${esc(p.start)}–${esc(p.end)}</td>`;
      dates.forEach((date, day) => {
        if (covered.has(`${day}|${r}`)) return;
        const span = spans[`${day}|${i}`] ? ` rowspan="${spans[`${day}|${i}`]}"` : '';
        if (blockedAt(day, i)) { h += '<td class="c off"></td>'; return; }
        const hol = holidayOn(date), ls = hol ? [] : lessonsAt(day, i, date, false), cls = classesOn(date).filter(e => overlaps(e, p));
        cls.forEach(e => placed.add(e.id));
        const live = ls.filter(l => !(l.skip || []).includes(date));
        const s = live.map(l => choiceOn(l, date).subject).find(Boolean) || cls.map(e => subj(e.subject)).find(Boolean);
        const open = live.length && live.every(l => l.group && !optionalArea(l.group) && !choiceOn(l, date).subject && !choiceOn(l, date).off);
        const isSel = sel && sel.kind === 'cell' && sel.day === day && sel.period === i;
        const style = s ? ` style="background:${s.color}22;border-color:${s.color}88;color:var(--strong)"` : '';
        h += `<td class="c${s ? ' full' : ''}${open ? ' slot' : ''}${hol ? ' hol' : ''}${isSel ? ' sel' : ''}${date === d && i === now ? ' now' : ''}${span ? ' span' : ''}" data-day="${day}" data-period="${i}"${span}${style}>
          ${ls.map(l => { const c = choiceOn(l, date), ss = c.subject, gone = (l.skip || []).includes(date);
            const time = l.start || l.end ? `<span class="r">${esc(timeOf(l, p).start)}–${esc(timeOf(l, p).end)}</span>` : '';
            if (gone) return `<span class="n cancel">${esc(ss ? ss.name : l.group || '')}</span><span class="r">${esc(t('tt.cancelled'))}</span>`;
            if (c.off) return `<span class="n">${esc(l.group)}</span><span class="r">${esc(t('tt.off'))}</span>`;
            return ss ? `<span class="n" style="color:${ss.color}">${esc(ss.name)}</span><span class="r">${roomHtml(roomFor(l, date, c))}</span>${time}${c.sub ? `<span class="r sub-note">${esc(subText(c))}</span>` : ''}`
              : l.group ? `<span class="n${optionalArea(l.group) ? ' opt' : ''}">${esc(l.group)}</span><span class="r">${esc(t(optionalArea(l.group) ? 'tt.optional' : 'tt.choose'))}</span>${time}` : ''; }).join('')}
          ${hol ? '' : spillsInto(day, i, date).map(l => { const ss = choiceOn(l, date).subject, tm = timeOf(l, plan.periods[l.period]);
            return `<span class="cont" data-home="${day}|${l.period}" title="${esc(`${tm.start}–${tm.end}`)}">↳ ${esc(ss ? ss.name : l.group || '')} <small>${esc(tm.start)}–${esc(tm.end)}</small></span>`; }).join('')}
          ${cls.map(e => `<span class="ev" data-event="${e.id}" title="${esc(`${e.time}–${classEnd(e)} ${e.title || (subj(e.subject) || {}).name || ''}`)}">${esc(e.time)} ${esc(e.title || (subj(e.subject) || {}).name || t('type.class'))}${e.room ? ' · ' + esc(e.room) : ''}</span>`).join('')}
          ${datesOn(date).filter(e => periodOfDate(e, day, date) === i).map(e => `<span class="ev mark ${e.type}" data-event="${e.id}" title="${esc([e.time, dateLabel(e)].filter(Boolean).join(' '))}">${esc(t('type.' + e.type))}${e.time ? ' ' + esc(e.time) : ''}</span>`).join('')}</td>`;
      });
      h += '</tr>';
    });
    h += '</table>';
    // Class sessions that fit no period (no time, after the last period, on a free day) are listed below.
    const rest = Array.from({length: 7}, (_, i) => addDays(ws, i)).flatMap(x => classesOn(x)).filter(e => !placed.has(e.id));
    if (rest.length) h += `<div class="group-h">${esc(t('tt.moreClasses'))}</div>` + rest.map(e => eventRow(e)).join('');
    const later = Array.from({length: 7 - plan.days}, (_, i) => addDays(ws, plan.days + i)).flatMap(datesOn);
    if (later.length) h += `<div class="group-h">${esc(t('tt.moreDates'))}</div>` + later.map(e => eventRow(e)).join('');
    return h;
  },
  tasks() {
    const d = today(), open = plan.tasks.filter(x => !x.done), done = plan.tasks.filter(x => x.done);
    const groups = [['g.overdue', x => validIso(x.due) && x.due < d, true], ['g.today', x => x.due === d], ['g.tomorrow', x => x.due === addDays(d, 1)],
      ['g.week', x => validIso(x.due) && dayDiff(d, x.due) >= 2 && dayDiff(d, x.due) <= 7], ['g.later', x => validIso(x.due) && dayDiff(d, x.due) > 7], ['g.noDate', x => !validIso(x.due)]];
    let h = `<div class="view-title"><h1>${esc(t('ui.homework'))}</h1><span class="sub">${esc(t('ui.openCount', {n: open.length}))}</span></div>
      <div class="quick"><input class="field-in title-in" id="qTitle" placeholder="${esc(t('ui.taskPh'))}">
        <select id="qSubject">${subjectOptions('')}</select><input type="date" id="qDue" title="${esc(t('ui.due'))}"><button class="btn-sm primary" id="qAdd">${esc(t('ui.add'))}</button></div>`;
    const byDue = (a, b) => (a.due || '9999').localeCompare(b.due || '9999');
    for (const [k, f, red] of groups) {
      const list = open.filter(f).sort(byDue);
      if (list.length) h += `<div class="group-h${red ? ' red' : ''}">${esc(t(k))} · ${list.length}</div>${list.map(taskRow).join('')}`;
    }
    if (!open.length) h += `<div class="empty-s">${esc(t('ui.allDone'))}</div>`;
    if (done.length) h += `<div class="group-h"><label style="cursor:pointer"><input type="checkbox" id="showDone"${settings.showDone ? ' checked' : ''}> ${esc(t('g.done'))} · ${done.length}</label></div>` +
      (settings.showDone ? done.sort((a, b) => (b.due || '').localeCompare(a.due || '')).map(taskRow).join('') : '');
    return h;
  },
  events() {
    const d = today(), list = plan.events.slice().sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    const future = list.filter(e => !validIso(e.date) || e.date >= d), past = list.filter(e => validIso(e.date) && e.date < d);
    let h = `<div class="view-title"><h1>${esc(t('ui.dates'))}</h1><span class="sub">${esc(t('ui.datesHint'))}</span></div>
      <div class="quick"><select id="qType">${EVENT_TYPES.map(ty => `<option value="${ty}">${esc(t('type.' + ty))}</option>`).join('')}</select>
        <select id="qSubject">${subjectOptions('')}</select><input class="field-in title-in" id="qTitle" placeholder="${esc(t('ui.eventPh'))}">
        <input type="date" id="qDate"><input type="time" id="qTime" title="${esc(t('ui.time'))}"><button class="btn-sm primary" id="qAdd">${esc(t('ui.add'))}</button></div>`;
    let month = '';
    for (const e of future) {
      const m = validIso(e.date) ? fmtDate(e.date, {month: 'long', year: 'numeric'}) : t('g.noDate');
      if (m !== month) { month = m; h += `<div class="group-h">${esc(m)}</div>`; }
      h += eventRow(e);
    }
    if (!future.length) h += `<div class="empty-s">${esc(t('ui.noDates'))}</div>`;
    if (past.length) h += `<div class="group-h">${esc(t('g.past'))} · ${past.length}</div>` + past.reverse().slice(0, 30).map(e => eventRow(e)).join('');
    return h;
  },
  grades() {
    const cfg = gradeCfg(), tm = terms(), list = plan.subjects.filter(s => gradable(s) && gradesIn(s.id).length);
    const avgs = list.map(s => subjectAverage(s.id).avg).filter(v => v != null);
    const overall = avgs.length ? avgs.reduce((a, b) => a + b, 0) / avgs.length : null;
    const count = list.reduce((n, s) => n + gradesIn(s.id).length, 0);
    const card = s => {
      const a = subjectAverage(s.id), gs = gradesIn(s.id).slice().sort((x, y) => (x.date || '').localeCompare(y.date || ''));
      return `<div class="pcard gcard"><h2>${chip(s)}<span class="flex"></span><span class="badge ${gradeTone(a.avg)}" title="${esc(t('grade.avgOf', {n: a.n}))}">Ø ${esc(fmtGrade(a.avg))}</span></h2>
        ${a.per.filter(p => gs.some(g => catOf(g).id === p.cat.id)).map(p => `<div class="grow-row"><span class="gcat">${esc(p.cat.name)} <span class="meta">${p.weight} %</span></span>
          <span class="gchips">${gs.filter(g => catOf(g).id === p.cat.id).map(g => `<button class="gchip ${gradeTone(gradeValue(g.value))}${sel && sel.kind === 'grade' && sel.id === g.id ? ' sel' : ''}" data-grade="${g.id}" title="${esc([g.title, validIso(g.date) ? fmtDate(g.date) : '', (+g.weight || 1) !== 1 ? '×' + g.weight : ''].filter(Boolean).join(' · '))}">${esc(g.value || '–')}${(+g.weight || 1) !== 1 ? `<sub>×${esc(g.weight)}</sub>` : ''}</button>`).join('')}</span>
          <span class="meta">Ø ${esc(fmtGrade(p.avg))}</span></div>`).join('')}</div>`;
    };
    const opts = (arr, cur) => arr.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(cur) ? ' selected' : ''}>${esc(l)}</option>`).join('');
    const calc = settings.gradeCalc || {};
    let res = '';
    if (calc.subject && calc.target) {
      const need = neededGrade(calc.subject, calc.cat || cfg.cats[0].id, gradeValue(calc.target) ?? NaN), sc = SCALES[cfg.scale];
      res = need == null ? '' : (cfg.scale === 'g16' ? need < sc.min - 0.3 : need > sc.max) ? t('grade.calcNo')
        : (cfg.scale === 'g16' ? need >= sc.max : need <= sc.min) ? t('grade.calcSafe') : t('grade.calcNeed', {g: fmtGrade(need)});
    }
    return `<div class="view-title"><h1>${esc(t('view.grades'))}</h1><span class="sub">${esc(count ? t(count === 1 ? 'grade.overall1' : 'grade.overall', {avg: fmtGrade(overall), n: count}) : t('grade.hint'))}</span></div>
      <div class="quick"><select id="qSubject">${gradeSubjectOptions('')}</select>
        <input class="field-in" id="qGrade" style="width:90px" placeholder="${esc(t('grade.valuePh.' + (cfg.scale === 'g16' && !cfg.plus ? 'g16plain' : cfg.scale)))}">
        <select id="qCat">${opts(cfg.cats.map(c => [c.id, c.name]), settings.gradeLastCat || '')}</select>
        <input class="field-in title-in" id="qTitle" placeholder="${esc(t('grade.titlePh'))}"><input type="date" id="qDate">
        <button class="btn-sm primary" id="qAdd">${esc(t('ui.add'))}</button></div>
      ${tm.length ? `<div class="weeknav"><span class="meta">${esc(t('grade.term'))}</span><select class="wt-sel" data-gterm>${opts([['', t('grade.allTerms')], ...tm.map(x => [x.id, x.name])], settings.gradeTerm || '')}</select></div>` : ''}
      <div class="cards">${list.map(card).join('') || `<div class="empty-s">${esc(t('grade.none'))}</div>`}
        <div class="pcard"><h2>${esc(t('grade.calc'))}</h2>
          <div class="calc"><select data-gcalc="subject">${opts([['', t('ui.noSubject')], ...plan.subjects.filter(gradable).map(s => [s.id, s.name])], calc.subject || '')}</select>
            <select data-gcalc="cat">${opts(cfg.cats.map(c => [c.id, c.name]), calc.cat || '')}</select>
            <input class="field-in" data-gcalc="target" style="width:80px" value="${esc(calc.target || '')}" placeholder="${esc(t('grade.targetPh'))}"></div>
          <div class="calc-res">${esc(res || t('grade.calcHint'))}</div></div></div>`;
  },
  subjects() {
    return `<div class="view-title"><h1>${esc(t('ui.subjects'))}</h1><span class="sub">${esc(t('ui.subjectsHint'))}</span></div>
      <div class="quick"><input class="field-in title-in" id="qTitle" placeholder="${esc(t('ui.subjectPh'))}"><button class="btn-sm primary" id="qAdd">${esc(t('ui.add'))}</button></div>
      ${['', ...groups()].map(g => {
        const list = plan.subjects.filter(s => (s.group || '').trim() === g).sort((a, b) => g ? (a.category || '').localeCompare(b.category || '') || a.name.localeCompare(b.name) : 0);
        return (g ? `<div class="group-h">${esc(t('ui.catalog', {name: g}))} · ${list.length}</div>` : '') + list.map(s => `<div class="row${sel && sel.kind === 'subject' && sel.id === s.id ? ' sel' : ''}" data-subject="${s.id}">
        ${chip(s)}${s.category ? `<span class="badge">${esc(s.category)}</span>` : ''}${s.weekType && cycle() ? `<span class="badge">${esc(t('tt.weekType', {name: s.weekType}))}</span>` : ''}<span class="grow meta">${esc([s.teacher, s.room].filter(Boolean).join(' · '))}</span>
        ${g ? '' : `<span class="meta">${esc(t('ui.lessonsPerWeek', {n: plan.lessons.filter(l => l.subject === s.id && termOk(l, today())).length}))}</span>`}</div>`).join('');
      }).join('')}`;
  }
};
/* `plain`: only subjects of no elective area (for normal timetable slots). */
const subjectOptions = (cur, plain = false) => {
  const o = list => list.map(s => `<option value="${s.id}"${s.id === cur ? ' selected' : ''}>${esc(s.name)}</option>`).join('');
  return `<option value="">${esc(t('ui.noSubject'))}</option>` + o(plan.subjects.filter(s => !(s.group || '').trim()))
    + (plain ? '' : groups().map(g => `<optgroup label="${esc(g)}">${o(plan.subjects.filter(s => (s.group || '').trim() === g))}</optgroup>`).join(''));
};
const groupList = () => `<datalist id="groupList">${groups().map(g => `<option value="${esc(g)}">`).join('')}</datalist>`;

function renderView() {
  // The tab „Leben“ shows its own frame; the school view is drawn again when it comes back (setView).
  if (inLife()) { buildRail(); return; }
  const v = $('#view');
  const focus = document.activeElement && document.activeElement.id;
  const keep = {title: $('#qTitle') && $('#qTitle').value, subject: $('#qSubject') && $('#qSubject').value};
  const keepIn = ['qFront', 'qBack', 'drillIn'].map(id => [id, $('#' + id) && $('#' + id).value]);
  if (!VIEWS[settings.view]) settings.view = 'today';
  buildRail();
  v.innerHTML = (isLearnView(settings.view) && !(settings.view === 'learn' && drill) ? learnTabsHtml() : '') + VIEWS[settings.view]();
  keepIn.forEach(([id, val]) => { if (val && $('#' + id)) $('#' + id).value = val; });
  // Quick-add fields keep what was being typed when the view is redrawn.
  if (keep.title && $('#qTitle')) $('#qTitle').value = keep.title;
  if (keep.subject && $('#qSubject')) $('#qSubject').value = keep.subject;
  if ($('#qDue') && !$('#qDue').value) $('#qDue').value = nextLesson($('#qSubject').value);
  if ($('#qDate') && !$('#qDate').value) $('#qDate').value = settings.view === 'grades' ? today() : addDays(today(), 7);
  if (focus && $('#' + focus)) $('#' + focus).focus();
  if ($('#drillIn')) $('#drillIn').focus();
  if (!inLife()) $$('#tools .ibtn.view').forEach(b => b.classList.toggle('active', b.dataset.act === 'viewStudy' ? isLearnView(settings.view) : b.dataset.act === 'view' + settings.view[0].toUpperCase() + settings.view.slice(1)));
}
/* The panel on the right: details of what is selected (or of the selected timetable cell). */
function renderDetails() {
  const box = $('#details');
  const field = (label, html) => `<div class="ed-field"><label>${esc(t(label))}</label>${html}</div>`;
  if (!sel) { box.innerHTML = `<div class="empty">${esc(t('ui.selectHint'))}</div>`; return; }
  if (sel.kind === 'cell') {
    const p = plan.periods[sel.period], date = addDays(shownMonday(), sel.day), hol = holidayOn(date);
    const all = plan.lessons.filter(l => l.day === sel.day && l.period === sel.period), l = lessonAt(sel.day, sel.period, date, false);
    const c = l ? plannedOn(l, date) : {}, weekly = l && weeklyArea(l.group);
    const cur = weekly ? (c.subject || {}).id : l && l.subject;
    const pal = list => `<div class="palette">${list.map(s => `<button data-assign="${s.id}" class="${cur === s.id ? 'on' : ''}" title="${esc([s.category, s.room, s.teacher].filter(Boolean).join(' · '))}"><i style="background:${s.color}"></i>${esc(s.name)}</button>`).join('')}</div>`;
    const offers = l && l.group ? offersFor(l.group, sel.day, sel.period, date) : [];
    const cats = [...new Set(offers.map(s => (s.category || '').trim()))];
    const catalog = cats.map(k => `${cats.length > 1 || k ? `<div class="sub-sect">${esc(k || t('area.noCategory'))}</div>` : ''}${pal(offers.filter(s => (s.category || '').trim() === k))}`).join('');
    const subBox = x => {
      const v = subOn(x, date) || {}, opt = (k, label) => `<option value="${k}"${(v.kind || '') === k ? ' selected' : ''}>${esc(t(label))}</option>`;
      return `<div class="ed-field"><label>${esc(t('tt.subDay', {date: fmtDate(date)}))}</label><select data-lsub="kind" data-lsubid="${x.id}">${opt('', 'tt.subNone')}${opt('teacher', 'tt.sub.teacher')}${opt('subject', 'tt.sub.subject')}</select></div>
        ${v.kind === 'subject' ? field('tt.subSubject', `<select data-lsub="subject" data-lsubid="${x.id}">${subjectOptions(v.subject || '')}</select>`) : ''}
        ${v.kind ? field('tt.subTeacher', `<input class="field-in" data-lsub="teacher" data-lsubid="${x.id}" value="${esc(v.teacher || '')}" placeholder="${esc(t('tt.subTeacherPh'))}">`) : ''}`;
    };
    const lessonBox = x => {
      const ss = subj(x.subject), x_on = x === l;
      return `<div class="lesson-box${x_on ? ' active' : ''}">
        <div class="lb-h">${ss ? chip(ss) : x.group ? openSlot(x.group) : `<span class="meta">${esc(t('tt.empty'))}</span>`}
          ${x_on ? `<span class="badge ok">${esc(t('tt.thisWeekOn'))}</span>` : ''}<span class="flex"></span><button class="btn-sm danger-btn" data-ldel="${x.id}">${esc(t('a.delete'))}</button></div>
        ${field(x.group && weeklyArea(x.group) ? 'tt.fixedChoice' : 'ui.subject', `<select data-l="subject" data-lid="${x.id}">${subjectOptions(weeklyArea(x.group) && !x.everyWeek ? '' : x.subject, !x.group)}</select>`)}
        ${field('tt.roomWeekly', `<input class="field-in" data-l="room" data-lid="${x.id}" value="${esc(x.room || '')}" placeholder="${esc((ss || {}).room || t('tt.roomNone'))}">`)}
        <div class="ed-field"><label>${esc(t('tt.roomDay', {date: fmtDate(date)}))}</label><input class="field-in" data-lroomday="${x.id}" value="${esc((x.roomOn || {})[date] || '')}" placeholder="${esc(t('tt.roomDayPh'))}"></div>
        ${subBox(x)}
        <details class="more"${x.group || !x.subject || (x.terms || []).length || x.weekType || x.start || x.end || (x.skip || []).includes(date) ? ' open' : ''}><summary>${esc(t('tt.moreOptions'))}</summary>
        ${field('tt.group', `<input class="field-in" data-l="group" data-lid="${x.id}" list="groupList" value="${esc(x.group || '')}" placeholder="${esc(t('tt.groupPh'))}">`)}
        ${terms().length ? field('tt.terms', `<div class="term-checks">${terms().map(tm => `<label><input type="checkbox" data-lterm="${x.id}|${tm.id}"${(x.terms || []).includes(tm.id) ? ' checked' : ''}> ${esc(tm.name)}</label>`).join('')}</div>
          <div class="meta">${esc(t('tt.termsHint'))}</div>`) : ''}
        ${cycle() ? field('tt.weekTypeOnly', `<select data-l="weekType" data-lid="${x.id}"><option value="">${esc(t('tt.everyWeek'))}</option>${weekNames().map(n => `<option value="${esc(n)}"${x.weekType === n ? ' selected' : ''}>${esc(t('tt.weekType', {name: n}))}</option>`).join('')}</select>`) : ''}
        ${field('tt.ownTime', `<div class="two"><input type="time" data-l="start" data-lid="${x.id}" value="${esc(x.start || '')}" placeholder="${esc(p.start)}"><input type="time" data-l="end" data-lid="${x.id}" value="${esc(x.end || '')}"></div><div class="meta">${esc(t('tt.ownTimeHint', {start: p.start, end: p.end}))}</div>`)}
        <label class="switch"><input type="checkbox" data-lskip="${x.id}"${(x.skip || []).includes(date) ? ' checked' : ''}><span></span>${esc(t('tt.skipDay', {date: fmtDate(date)}))}</label></details></div>`;
    };
    box.innerHTML = `<div class="sect">${esc(dayName(sel.day))}, ${esc(fmtDate(date, {day: 'numeric', month: 'short'}))} · ${sel.period + 1}. ${esc(periodName())} (${esc(p.start)}–${esc(p.end)})${cycle() ? ' · ' + esc(t('tt.weekType', {name: weekTypeOf(date)})) : ''}</div>
      ${hol ? `<p class="hint warn-row">${esc(t('tt.holiday', {name: hol.name}))}</p>` : ''}
      ${l && l.group ? `<div class="sect">${esc(t(weekly ? 'area.chooseFor' : 'ui.catalog', {name: l.group, date: fmtDate(date)}))}</div>
        <div class="area-seg" title="${esc(t('area.modeHint'))}"><button data-area-mode="1" class="${weekly ? 'on' : ''}">${esc(t('area.modeWeekly'))}</button><button data-area-mode="0" class="${weekly ? '' : 'on'}">${esc(t('area.modeFixed'))}</button></div>
        <label class="switch" style="margin:0 0 8px"><input type="checkbox" data-area-opt${optionalArea(l.group) ? ' checked' : ''}><span></span>${esc(t('area.optional'))}</label>
        ${offers.length ? catalog : `<p class="hint" style="color:var(--dim)">${esc(t('area.noOffers'))}</p>`}
        ${weekly ? `<p class="pick-btns"><button class="btn-sm${c.off ? ' on' : ''}" data-pick-off>${esc(t('area.off'))}</button>
          ${c.picked && c.subject ? `<button class="btn-sm" data-pick-fixed>${esc(t('area.everyWeek'))}</button>` : ''}
          ${c.picked ? `<button class="btn-sm" data-pick-clear>${esc(t('area.clear'))}</button>` : ''}</p>
          <p class="hint" style="color:var(--dim)">${esc(t(c.picked ? 'area.pickedHint' : l.subject && l.everyWeek ? 'area.fixedHint' : 'area.weeklyHint'))}</p>` : ''}
        <details class="more"><summary>${esc(t('tt.allSubjects'))}</summary>${pal(plan.subjects.filter(s => !offers.includes(s)))}</details>`
      : pal(plan.subjects.filter(s => !(s.group || '').trim()))}
      ${all.length ? '' : `<p class="hint" style="color:var(--dim)">${esc(t('ui.cellHint'))}</p>`}
      ${all.map(lessonBox).join('')}${groupList()}
      <p><button class="btn-sm" data-ladd>${esc(t(all.length ? 'tt.addAnother' : 'tt.addSlot'))}</button></p>
      ${all.length > 1 || terms().length ? `<p class="hint" style="color:var(--dim)">${esc(t('tt.cellTermsHint'))}</p>` : ''}`;
    return;
  }
  if (sel.kind === 'task') {
    const x = plan.tasks.find(y => y.id === sel.id); if (!x) return;
    box.innerHTML = `<div class="sect">${esc(t('ui.homeworkOne'))}</div>
      ${field('ui.title', `<input class="field-in" data-f="title" value="${esc(x.title)}">`)}
      ${field('ui.subject', `<select data-f="subject">${subjectOptions(x.subject)}</select>`)}
      ${field('ui.due', `<div class="two"><input type="date" data-f="due" value="${esc(x.due || '')}"><button class="btn-sm" data-next-lesson>${esc(t('ui.nextLesson'))}</button></div>`)}
      ${field('ui.notes', `<textarea data-f="notes">${esc(x.notes || '')}</textarea>`)}
      <label class="switch"><input type="checkbox" data-f="done"${x.done ? ' checked' : ''}><span></span>${esc(t('ui.markDone'))}</label>
      ${Files.attached('task', x.id)}
      <p><button class="btn-sm danger-btn" data-act="deleteSel">${esc(t('a.delete'))}</button></p>`;
  } else if (sel.kind === 'event') {
    const e = plan.events.find(y => y.id === sel.id); if (!e) return;
    box.innerHTML = `<div class="sect">${esc(t('type.' + e.type))}</div>
      ${field('ui.type', `<select data-f="type">${EVENT_TYPES.map(ty => `<option value="${ty}"${ty === e.type ? ' selected' : ''}>${esc(t('type.' + ty))}</option>`).join('')}</select>`)}
      ${field('ui.title', `<input class="field-in" data-f="title" value="${esc(e.title)}">`)}
      ${field('ui.subject', `<select data-f="subject">${subjectOptions(e.subject)}</select>`)}
      ${e.type === 'class' || e.room ? field('ui.room', `<input class="field-in" data-f="room" value="${esc(e.room || '')}">`) : ''}
      ${field('ui.dateTime', `<div class="two"><input type="date" data-f="date" value="${esc(e.date || '')}"><input type="time" data-f="time" value="${esc(e.time || '')}"></div>`)}
      ${e.time ? field('ui.minutes', `<input class="field-in" type="number" min="5" max="600" step="5" data-f="minutes" value="${esc(e.minutes || 90)}">`) : ''}
      ${field('ui.notes', `<textarea data-f="notes" placeholder="${esc(t('ui.eventNotesPh'))}">${esc(e.notes || '')}</textarea>`)}
      ${STUDY_TYPES.includes(e.type) && validIso(e.date) ? (() => {
        const tp = e.topics || [], pr = topicProgress(e), ss = sessions().filter(x => x.event === e.id), cfg = studyCfg();
        return `<div class="sect">${esc(t('study.prep'))}${pr != null ? ` · ${pr} %` : ''}</div>
          ${pr != null ? `<div class="prog"><i style="width:${pr}%"></i></div>` : ''}
          <div class="topics">${tp.map(x => `<div class="topic"><label><input type="checkbox" data-topic-done="${x.id}"${x.done ? ' checked' : ''}> ${esc(x.text)}</label><button class="x" data-topic-del="${x.id}" title="${esc(t('a.delete'))}">×</button></div>`).join('')}</div>
          <input class="field-in" data-topic-add placeholder="${esc(t('study.topicPh'))}" style="width:100%">
          ${field('study.total', `<div class="two"><input class="field-in" type="number" min="15" step="15" data-f="prepMinutes" value="${esc(e.prepMinutes || '')}" placeholder="${esc(cfg.total[e.type] || 120)}"><span class="meta">${esc(t('study.minutesTotal'))}</span></div>`)}
          <p><button class="btn-sm primary" data-plan-study>${esc(t(ss.length ? 'study.replan' : 'study.makePlan'))}</button></p>
          ${ss.length ? `<div class="sessions">${ss.map(x => `<div class="sess${x.done ? ' done' : ''}"><span>${esc(fmtDate(x.date))} · ${esc(sessionStart(x))}</span><span class="grow">${esc(x.topic || '')}</span><span class="meta">${esc(t('study.min', {n: x.minutes}))}</span><button class="x" data-sess-del="${x.id}" title="${esc(t('a.delete'))}">×</button></div>`).join('')}</div>` : ''}
          ${(() => { const ks = decks().filter(k => k.event === e.id || (!k.event && e.subject && k.subject === e.subject));
            return `<div class="sect">${esc(t('learn.cardsFor'))}</div>${ks.map(k => `<div class="sess"><span class="grow">${esc(k.name)}</span><span class="meta">${esc(t('learn.nDue', {n: dueCards(k).length}))}</span><button class="btn-sm" data-open-deck="${k.id}">${esc(t('learn.open'))}</button></div>`).join('')}
              <p><button class="btn-sm" data-deck-for="${e.id}">${esc(t('learn.deckFor'))}</button></p>`; })()}
          ${PTest.section({event: e.id})}`;
      })() : ''}
      ${Files.attached('event', e.id)}
      <p><button class="btn-sm" data-copy-week>${esc(t('ui.copyWeek'))}</button> ${['exam', 'test', 'talk'].includes(e.type) ? `<button class="btn-sm" data-grade-for="${e.id}">${esc(t(grades().some(g => g.event === e.id) ? 'grade.showForEvent' : 'grade.forEvent'))}</button> ` : ''}<button class="btn-sm danger-btn" data-act="deleteSel">${esc(t('a.delete'))}</button></p>`;
  } else if (sel.kind === 'appt') {
    const a = appts().find(y => y.id === sel.id); if (!a) return;
    box.innerHTML = `<div class="sect">${esc(t('appt.one'))}</div>
      ${field('ui.title', `<input class="field-in" data-f="title" value="${esc(a.title || '')}" placeholder="${esc(t('appt.untitled'))}">`)}
      ${field(a.repeat ? 'appt.date' : 'appt.dates', `<div class="two"><input type="date" data-f="date" value="${esc(a.date || '')}">${a.repeat ? '' : `<input type="date" data-f="dateTo" value="${esc(a.dateTo || '')}" min="${esc(a.date || '')}" title="${esc(t('appt.to'))}">`}</div>`)}
      ${field('appt.time', `<div class="two"><input type="time" data-f="time" value="${esc(a.time || '')}"><input type="time" data-f="end" value="${esc(a.end || '')}"></div><div class="meta">${esc(t('appt.timeHint'))}</div>`)}
      ${field('appt.place', `<input class="field-in" data-f="place" value="${esc(a.place || '')}">`)}
      ${field('appt.repeat', `<select data-f="repeat">${REPEATS.map(r => `<option value="${r}"${(a.repeat || '') === r ? ' selected' : ''}>${esc(t('appt.rep.' + (r || 'none')))}</option>`).join('')}</select>`)}
      ${a.repeat ? field('appt.interval', `<div class="two"><input class="field-in" type="number" min="1" max="99" data-f="every" value="${apptEvery(a)}" style="max-width:72px"><span class="meta">${esc(t('appt.unit.' + a.repeat))}</span></div>`) : ''}
      ${a.repeat === 'weekly' ? field('appt.weekdays', `<div class="seg appt-wd">${Array.from({length: 7}, (_, i) => `<button class="${apptDays(a).includes(i) ? 'active' : ''}" data-appt-wd="${i}" title="${esc(dayName(i))}">${esc(dayName(i, 'short'))}</button>`).join('')}</div>`) : ''}
      ${a.repeat ? field('appt.until', `<input type="date" data-f="until" value="${esc(a.until || '')}" min="${esc(a.date || '')}">`) : ''}
      ${a.repeat ? `<div class="meta">↻ ${esc(apptRule(a))}</div>` : ''}
      ${a.repeat && (a.skip || []).length ? field('appt.skipped', `<div class="sessions">${[...a.skip].sort().map(x => `<div class="sess"><span class="grow">${esc(fmtDate(x, {weekday: 'short', day: 'numeric', month: 'short', year: 'numeric'}))}</span><button class="btn-sm" data-appt-unskip="${x}" title="${esc(t('appt.restoreHint'))}">${esc(t('appt.restore'))}</button></div>`).join('')}</div>`) : ''}
      ${field('ui.color', `<div class="colors">${COLORS.map(c => `<button data-color="${c}" class="${c === (a.color || APPT_COLOR) ? 'on' : ''}" style="background:${c}"></button>`).join('')}</div>`)}
      ${field('ui.notes', `<textarea data-f="notes">${esc(a.notes || '')}</textarea>`)}
      ${(() => { const od = a.repeat && validIso(sel.day) && occursOn(a, sel.day) ? sel.day : '';
        if (!od) return `<p><button class="btn-sm danger-btn" data-act="deleteSel">${esc(t(a.repeat ? 'appt.delSeries' : 'a.delete'))}</button></p>`;
        const dt = fmtDate(od, {weekday: 'short', day: 'numeric', month: 'short'});
        return `<div class="sect">${esc(t('appt.thisOne', {date: dt}))}</div>
          <p><button class="btn-sm" data-appt-detach="${od}" title="${esc(t('appt.detachHint'))}">${esc(t('appt.detach'))}</button> ${od > a.date ? `<button class="btn-sm" data-appt-split="${od}" title="${esc(t('appt.splitHint'))}">${esc(t('appt.split'))}</button>` : ''}</p>
          <p><button class="btn-sm danger-btn" data-appt-skip="${od}">${esc(t('appt.delOne'))}</button> ${od > a.date ? `<button class="btn-sm danger-btn" data-appt-cut="${od}">${esc(t('appt.delFrom'))}</button> ` : ''}<button class="btn-sm danger-btn" data-act="deleteSel">${esc(t('appt.delSeries'))}</button></p>`; })()}`;
  } else if (sel.kind === 'grade') {
    const g = grades().find(y => y.id === sel.id); if (!g) return;
    const cfg = gradeCfg(), v = gradeValue(g.value);
    box.innerHTML = `<div class="sect">${esc(t('grade.one'))}</div>
      ${field('ui.subject', `<select data-f="subject">${gradeSubjectOptions(g.subject)}</select>`)}
      ${field('grade.value', `<input class="field-in" data-f="value" value="${esc(g.value || '')}" placeholder="${esc(t('grade.valuePh.' + (cfg.scale === 'g16' && !cfg.plus ? 'g16plain' : cfg.scale)))}"><div class="meta">${esc(g.value && v == null ? t('grade.bad') : v != null ? t('grade.counts', {v: fmtGrade(v)}) : t('grade.empty'))}</div>`)}
      ${field('grade.cat', `<select data-f="cat">${cfg.cats.map(c => `<option value="${esc(c.id)}"${catOf(g).id === c.id ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select>`)}
      ${field('grade.weight', `<select data-f="weight">${[0.5, 1, 2, 3].map(w => `<option value="${w}"${(+g.weight || 1) === w ? ' selected' : ''}>${esc(t('grade.times', {w: lang === 'de' ? String(w).replace('.', ',') : w}))}</option>`).join('')}</select>`)}
      ${field('ui.title', `<input class="field-in" data-f="title" value="${esc(g.title || '')}" placeholder="${esc(t('grade.titlePh'))}">`)}
      ${field('grade.date', `<input type="date" data-f="date" value="${esc(g.date || '')}">`)}
      ${field('ui.notes', `<textarea data-f="notes">${esc(g.notes || '')}</textarea>`)}
      <p><button class="btn-sm danger-btn" data-act="deleteSel">${esc(t('a.delete'))}</button></p>`;
  } else if (sel.kind === 'deck') {
    deckDetails(box, field);
  } else if (sel.kind === 'file') {
    Files.details(box, field);
  } else if (sel.kind === 'subject') {
    const s = subj(sel.id); if (!s) return;
    box.innerHTML = `<div class="sect">${esc(t('ui.subject'))}</div>
      ${field('ui.name', `<input class="field-in" data-f="name" value="${esc(s.name)}">`)}
      ${field('ui.short', `<input class="field-in" data-f="short" value="${esc(s.short || '')}" maxlength="5">`)}
      ${field('ui.color', `<div class="colors">${COLORS.map(c => `<button data-color="${c}" class="${c === s.color ? 'on' : ''}" style="background:${c}"></button>`).join('')}</div>`)}
      ${field('ui.teacher', `<input class="field-in" data-f="teacher" value="${esc(s.teacher || '')}">`)}
      ${field('ui.roomDefault', `<input class="field-in" data-f="room" value="${esc(s.room || '')}">`)}
      ${field('tt.dayRooms', `<div class="day-rooms">${Array.from({length: plan.days}, (_, d) => `<label>${esc(dayName(d, 'short'))}<input class="field-in" data-sdayroom="${d}" value="${esc((s.dayRooms || {})[d] || '')}" placeholder="${esc(s.room || '')}"></label>`).join('')}</div><div class="meta">${esc(t('tt.dayRoomsHint'))}</div>`)}
      ${field('tt.group', `<input class="field-in" data-f="group" list="groupList" value="${esc(s.group || '')}" placeholder="${esc(t('tt.groupPh'))}">${groupList()}<div class="meta">${esc(t('tt.groupHint'))}</div>`)}
      <label class="switch"><input type="checkbox" data-nogrades${s.noGrades ? ' checked' : ''}><span></span>${esc(t('grade.noGrades'))}</label>
      ${s.noGrades ? '' : field('grade.subjectWeights', `<div class="term-checks">${gradeCfg().cats.map(c => `<label>${esc(c.name)} <input class="field-in" style="width:56px" data-sweight="${esc(c.id)}" value="${esc((gradeCfg().subjectWeights[s.id] || {})[c.id] ?? '')}" placeholder="${esc(c.weight)}"> %</label>`).join('')}</div><div class="meta">${esc(t('grade.subjectWeightsHint'))}</div>`)}
      ${s.group ? (() => {
        const slots = [...new Set(plan.lessons.filter(l => l.group === s.group).map(l => `${l.day}|${l.period}`))].sort();
        return field('area.category', `<input class="field-in" data-f="category" list="catList" value="${esc(s.category || '')}" placeholder="${esc(t('area.categoryPh'))}"><datalist id="catList">${categoriesOf(s.group).map(k => `<option value="${esc(k)}">`).join('')}</datalist>`)
          + (cycle() ? field('tt.weekTypeOnly', `<select data-f="weekType"><option value="">${esc(t('tt.everyWeek'))}</option>${weekNames().map(n => `<option value="${esc(n)}"${s.weekType === n ? ' selected' : ''}>${esc(t('tt.weekType', {name: n}))}</option>`).join('')}</select>`) : '')
          + (slots.length ? field('area.offeredIn', `<div class="term-checks">${slots.map(k => { const [dd, pp] = k.split('|').map(Number);
              return `<label><input type="checkbox" data-offered="${k}"${(s.offered || []).includes(k) ? ' checked' : ''}> ${esc(dayName(dd, 'short'))} ${pp + 1}.</label>`; }).join('')}</div><div class="meta">${esc(t('area.offeredHint'))}</div>`) : '');
      })() : ''}
      <p><button class="btn-sm danger-btn" data-act="deleteSel">${esc(t('a.delete'))}</button></p>`;
  }
}
/* The coming seven days at a glance. */
function renderWeekAhead() {
  const d = today();
  $('#weekAhead').innerHTML = Array.from({length: 7}, (_, i) => {
    const day = addDays(d, i), w = weekday(day);
    const tasks = plan.tasks.filter(x => !x.done && x.due === day), events = plan.events.filter(e => e.date === day), cal = calEventsOn(day), ap = apptsOn(day);
    const st = sessions().filter(x => x.date === day && !x.done).sort((a, b) => sessionStart(a).localeCompare(sessionStart(b)));
    const n = (w < plan.days ? plan.lessons.filter(l => l.day === w && !blockedAt(w, l.period) && lessonOn(l, day) && !choiceOn(l, day).off).length : 0) + classesOn(day).length;
    return `<div class="sect">${esc(i === 0 ? t('d.today') : i === 1 ? t('d.tomorrow') : fmtDate(day, {weekday: 'long', day: 'numeric', month: 'short'}))}
      <span style="float:right;text-transform:none;letter-spacing:0;font-weight:400">${n ? esc(t(n === 1 ? 'ui.nLesson' : 'ui.nLessons', {n})) : ''}</span></div>
      ${events.map(e => eventRow(e, false)).join('')}${tasks.map(x => taskRow(x, true)).join('')}${st.map(studyRow).join('')}${ap.map(a => apptRow(a, day)).join('')}${cal.map(calRow).join('')}${!events.length && !tasks.length && !cal.length && !st.length && !ap.length ? `<div class="empty-s">—</div>` : ''}`;
  }).join('');
}
function updateStatus() {
  if (!plan) return;
  const open = plan.tasks.filter(x => !x.done).length, d = today();
  const next = plan.events.filter(e => e.type !== 'class' && validIso(e.date) && e.date >= d).sort((a, b) => a.date.localeCompare(b.date))[0];
  const st = $('#stState');
  st.className = 'st-state' + (dirty ? ' dirty' : '');
  st.textContent = dirty ? t('st.saving') : t('st.saved');
  $('#stTasks').textContent = t('st.tasks', {n: open});
  $('#stNext').textContent = next ? t('st.next', {what: [t('type.' + next.type), (subj(next.subject) || {}).name].filter(Boolean).join(' '), when: relDay(next.date)}) : '';
  $('#stDate').textContent = fmtDate(d, {weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'});
  $('#apptitle').textContent = `${inLife() ? t('mode.life') : t('view.' + settings.view)}  —  Plan Studio`;
  if (inLife() && lifeSt) {
    st.className = 'st-state' + (lifeSt.busy ? ' dirty' : ''); st.textContent = lifeSt.state;
    $('#stTasks').textContent = lifeSt.goal; $('#stNext').textContent = lifeSt.info;
  }
  document.title = 'Plan Studio';
  syncDisabled();
}
function renderAll() { if (!plan) return; wtCache = {}; renderView(); renderDetails(); renderWeekAhead(); updateStatus(); }

/* ================= Interaction ================= */
const view = $('#view');
view.addEventListener('click', e => {
  const sd = e.target.closest('[data-sdone]');
  if (sd) { const x = sessions().find(y => y.id === sd.dataset.sdone); if (x) change(() => { x.done = sd.checked; }); return; }
  const tm = e.target.closest('[data-timer]');
  if (tm) { startTimer(tm.dataset.timer); return; }
  const pf = e.target.closest('[data-plan-for]');
  if (pf) { const ev = eventOf(pf.dataset.planFor); if (!ev) return; const r = planStudy(ev); change(() => { plan.study = r.list; }); toast(r.made ? t('study.planned', {n: r.made}) : t('study.noDays')); return; }
  const od = settings.view === 'plans' && e.target.closest('[data-open-deck]');
  if (od) { openDeck(od.dataset.openDeck); return; }
  const nf = settings.view === 'plans' && e.target.closest('[data-deck-for]'), nev = nf && eventOf(nf.dataset.deckFor);
  if (nev) { newDeck({name: [nev.title || t('type.' + nev.type), (subj(nev.subject) || {}).name].filter(Boolean).join(' · '), subject: nev.subject || '', event: nev.id}); return; }
  const done = e.target.closest('[data-done]');
  if (done) { const x = plan.tasks.find(y => y.id === done.dataset.done); change(() => { x.done = done.checked; }); return; }
  if (e.target.id === 'showDone') { settings.showDone = e.target.checked; saveSettings(); renderView(); return; }
  if (e.target.id === 'qAdd') return quickAdd();
  if (inCal()) {
    if (e.target.matches('[data-calschool]')) { settings.calSchool = e.target.checked; saveSettings(); renderView(); renderWeekAhead(); return; }
    const cm = e.target.closest('[data-cmonth]');
    if (cm) { const n = +cm.dataset.cmonth; if (n) calMonth = addMonths(calMonth || today(), n); else { calDay = today(); calMonth = firstOfMonth(calDay); } renderView(); return; }
    const add = e.target.closest('[data-appt-add]');
    if (add) { calDay = add.dataset.apptAdd; const a = newAppt(calDay); sel = {kind: 'appt', id: a.id}; showDetails(); setTimeout(() => { const f = document.querySelector('#details [data-f="title"]'); if (f) f.focus(); }, 0); return; }
    const ap = e.target.closest('[data-appt]');
    if (ap) { const c = ap.closest('[data-cday]'); if (c) calDay = c.dataset.cday; sel = apptSel(ap); showDetails(); return; }
    const ce = e.target.closest('[data-cday] [data-event]');
    if (ce) { calDay = ce.closest('[data-cday]').dataset.cday; sel = {kind: 'event', id: ce.dataset.event}; showDetails(); return; }
    const cd = e.target.closest('[data-cday]');
    if (cd) { calDay = cd.dataset.cday; if (calDay.slice(0, 7) !== calMonth.slice(0, 7)) calMonth = firstOfMonth(calDay); renderView(); return; }
  }
  const go = e.target.closest('[data-goto]');
  if (go) { const [date, day, period] = go.dataset.goto.split('|'); weekStart = mondayOf(date); sel = {kind: 'cell', day: +day, period: +period}; settings.view = 'week'; showDetails(); renderAll(); return; }

  const wk = e.target.closest('[data-week]');
  if (wk) { const n = +wk.dataset.week; weekStart = n ? addDays(shownMonday(), 7 * n) : null; renderView(); renderDetails(); return; }
  const da = e.target.closest('[data-date-add]');
  if (da) { const x = {id: uid(), type: 'test', subject: '', title: '', date: da.dataset.dateAdd, time: '', notes: ''}; change(() => plan.events.push(x)); sel = {kind: 'event', id: x.id}; showDetails(); setTimeout(() => { const f = document.querySelector('[data-f="title"]'); if (f) f.focus(); }, 0); return; }
  const ev = e.target.closest('.ev[data-event]');
  if (ev) { sel = {kind: 'event', id: ev.dataset.event}; showDetails(); return; }
  const home = e.target.closest('[data-home]');
  if (home) { const [day, period] = home.dataset.home.split('|').map(Number); sel = {kind: 'cell', day, period}; showDetails(); return; }
  const cell = e.target.closest('td.c:not(.off)');
  if (cell) { sel = {kind: 'cell', day: +cell.dataset.day, period: +cell.dataset.period}; showDetails(); return; }
  const gr = e.target.closest('[data-grade]');
  if (gr) { sel = {kind: 'grade', id: gr.dataset.grade}; showDetails(); return; }
  const row = e.target.closest('[data-task],[data-event],[data-subject],[data-appt]');
  if (row && !e.target.closest('input')) {
    sel = row.dataset.task ? {kind: 'task', id: row.dataset.task} : row.dataset.appt ? apptSel(row) : row.dataset.event ? {kind: 'event', id: row.dataset.event} : {kind: 'subject', id: row.dataset.subject};
    showDetails();
  }
});
view.addEventListener('dblclick', e => {
  const cd = inCal() && e.target.closest('[data-cday]');
  if (!cd || e.target.closest('[data-appt],[data-event],.dd-add')) return;
  calDay = cd.dataset.cday; const a = newAppt(calDay); sel = {kind: 'appt', id: a.id}; showDetails();
  setTimeout(() => { const f = document.querySelector('#details [data-f="title"]'); if (f) f.focus(); }, 0);
});
$('#weekAhead').addEventListener('click', e => {
  const sd = e.target.closest('[data-sdone]');
  if (sd) { const x = sessions().find(y => y.id === sd.dataset.sdone); if (x) change(() => { x.done = sd.checked; }); return; }
  const tm = e.target.closest('[data-timer]');
  if (tm) { startTimer(tm.dataset.timer); return; }
  const done = e.target.closest('[data-done]');
  if (done) { const x = plan.tasks.find(y => y.id === done.dataset.done); change(() => { x.done = done.checked; }); return; }
  const row = e.target.closest('[data-task],[data-event],[data-appt]');
  if (row) { sel = row.dataset.task ? {kind: 'task', id: row.dataset.task} : row.dataset.appt ? apptSel(row) : {kind: 'event', id: row.dataset.event}; settings.dockTab = 'details'; applySettings(); renderView(); }
});
view.addEventListener('change', e => {
  if (e.target.matches('[data-gterm]')) { settings.gradeTerm = e.target.value; saveSettings(); renderView(); return; }
  if (e.target.dataset.gcalc) { settings.gradeCalc = {...(settings.gradeCalc || {}), [e.target.dataset.gcalc]: e.target.value.trim()}; saveSettings(); renderView(); return; }
  if (e.target.matches('[data-wt]')) {
    const c = cycle(), m = shownMonday(), v = e.target.value;
    change(() => { c.overrides = {...(c.overrides || {})}; if (v) c.overrides[m] = v; else delete c.overrides[m]; });
    return;
  } if (e.target.id === 'qSubject' && $('#qDue')) $('#qDue').value = nextLesson(e.target.value); });
view.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.closest('.quick')) { e.preventDefault(); quickAdd(); } });
function showDetails() { settings.dockTab = 'details'; if (!settings.dock) settings.dock = true; applySettings(); renderView(); }
function quickAdd() {
  const title = (($('#qTitle') || {}).value || '').trim();
  if (inCal()) {
    if (!title) return $('#qTitle').focus();
    const date = validIso($('#qDate').value) ? $('#qDate').value : calDay || today();
    calDay = date; calMonth = firstOfMonth(date);
    newAppt(date, {title, time: $('#qTime').value || ''});
    $('#qTitle').value = ''; $('#qTime').value = ''; $('#qTitle').focus();
    toast(t('appt.added'));
  } else if (settings.view === 'tasks') {
    if (!title) return $('#qTitle').focus();
    const x = {id: uid(), title, subject: $('#qSubject').value, due: $('#qDue').value || '', done: false, notes: ''};
    change(() => plan.tasks.push(x));
    $('#qTitle').value = ''; $('#qDue').value = nextLesson($('#qSubject').value); $('#qTitle').focus();
    toast(t('toast.taskAdded'));
  } else if (settings.view === 'events') {
    const e = {id: uid(), type: $('#qType').value, subject: $('#qSubject').value, title, date: $('#qDate').value || '', time: $('#qTime').value || '', notes: ''};
    if (!title && !e.subject) return $('#qTitle').focus();
    change(() => plan.events.push(e));
    $('#qTitle').value = ''; $('#qTime').value = '';
    toast(t('toast.eventAdded'));
  } else if (settings.view === 'grades') {
    const value = ($('#qGrade').value || '').trim(), subject = $('#qSubject').value;
    if (!subject) return $('#qSubject').focus();
    if (value && gradeValue(value) == null) { toast(t('grade.bad')); return $('#qGrade').focus(); }
    const g = {id: uid(), subject, value, cat: $('#qCat').value, date: $('#qDate').value || today(), title, weight: 1, notes: ''};
    settings.gradeLastCat = g.cat;
    change(() => { plan.grades = [...grades(), g]; });
    $('#qGrade').value = ''; $('#qTitle').value = ''; $('#qGrade').focus();
    toast(t('grade.added'));
  } else if (settings.view === 'learn' && $('#qFront')) {
    const front = $('#qFront').value.trim(), back = $('#qBack').value.trim();
    if (!front) return $('#qFront').focus();
    if (!back) return $('#qBack').focus();
    const n = addCards(settings.learnDeck, [{front, back}]);
    if (!n) toast(t('learn.dupe'));
    $('#qFront').value = ''; $('#qBack').value = ''; $('#qFront').focus();
  } else if (settings.view === 'learn') {
    if (!title) return $('#qTitle').focus();
    newDeck({name: title, kind: $('#qKind').value, subject: $('#qSubject').value, folder: settings.learnFolder});
  } else if (settings.view === 'subjects') {
    if (!title) return $('#qTitle').focus();
    const s = {id: uid(), name: title, short: title.slice(0, 2), color: COLORS[plan.subjects.length % COLORS.length], teacher: '', room: ''};
    change(() => plan.subjects.push(s));
    $('#qTitle').value = ''; sel = {kind: 'subject', id: s.id}; renderAll();
  }
}
/* Editing in the details panel: text fields save when they lose focus or on Enter, the rest at once. */
$('#details').addEventListener('change', e => {
  const f = e.target.dataset.f;
  if (e.target.dataset.l) {
    const l = plan.lessons.find(x => x.id === e.target.dataset.lid), k = e.target.dataset.l;
    if (l) change(() => {
      l[k] = e.target.value.trim(); if (k === 'subject') l.everyWeek = !!l.subject;
      // A course with its own time moves to the period that time falls into.
      if ((k === 'start' || k === 'end') && l.start) {
        const best = bestPeriod(l);
        if (best != null && best !== l.period) { l.period = best; if (sel && sel.kind === 'cell') sel = {...sel, period: best}; toast(t('tt.moved', {n: best + 1})); }
      }
    });
    return;
  }
  if (e.target.matches('[data-area-opt]')) {
    const l = lessonAt(sel.day, sel.period, addDays(shownMonday(), sel.day), false); if (!l || !l.group) return;
    const on = e.target.checked;
    change(() => { plan.areas = {...(plan.areas || {}), [l.group]: {...areaOf(l.group), optional: on}}; });
    return;
  }
  if (e.target.matches('[data-nogrades]') && sel && sel.kind === 'subject') {
    const s = subj(sel.id), on = e.target.checked;
    if (s) change(() => { s.noGrades = on; });
    return;
  }
  if (e.target.dataset.sdayroom != null && sel && sel.kind === 'subject') {
    const s = subj(sel.id), d = e.target.dataset.sdayroom, v = e.target.value.trim();
    if (s) change(() => { s.dayRooms = {...(s.dayRooms || {})}; if (v) s.dayRooms[d] = v; else delete s.dayRooms[d]; });
    return;
  }
  if (e.target.dataset.sweight != null && sel && sel.kind === 'subject') {
    const id = sel.id, cat = e.target.dataset.sweight, v = e.target.value.trim().replace(',', '.');
    change(() => {
      const cfg = plan.gradeCfg = {...(plan.gradeCfg || {})}, sw = cfg.subjectWeights = {...(cfg.subjectWeights || {})};
      sw[id] = {...(sw[id] || {})};
      if (v === '' || !Number.isFinite(+v)) delete sw[id][cat]; else sw[id][cat] = Math.max(0, +v);
    });
    return;
  }
  if (e.target.dataset.lroomday) {
    const l = plan.lessons.find(x => x.id === e.target.dataset.lroomday), date = addDays(shownMonday(), sel.day), v = e.target.value.trim();
    if (l) change(() => {
      const r = {};
      for (const [k, x] of Object.entries(l.roomOn || {})) if (k >= addDays(today(), -400)) r[k] = x;   // old changes are dropped after a year
      if (v) r[date] = v; else delete r[date];
      l.roomOn = r;
    });
    return;
  }
  if (e.target.dataset.lsub) {
    const l = plan.lessons.find(x => x.id === e.target.dataset.lsubid), date = addDays(shownMonday(), sel.day), k = e.target.dataset.lsub, val = e.target.value.trim();
    if (l) change(() => {
      const r = {};
      for (const [d, x] of Object.entries(l.subOn || {})) if (d >= addDays(today(), -400)) r[d] = x;   // old ones are dropped after a year, like room changes
      if (k === 'kind' && !val) delete r[date];
      else { r[date] = {...r[date], [k]: val}; if (r[date].kind !== 'subject') delete r[date].subject; }
      l.subOn = r;
    });
    return;
  }
  if (e.target.matches('[data-topic-add]') && sel && sel.kind === 'event') {
    const ev = eventOf(sel.id), text = e.target.value.trim(); if (!ev || !text) return;
    change(() => { ev.topics = [...(ev.topics || []), {id: uid(), text, done: false}]; });
    setTimeout(() => { const i = $('#details [data-topic-add]'); if (i) i.focus(); }, 0);
    return;
  }
  if (e.target.dataset.topicDone && sel && sel.kind === 'event') {
    const ev = eventOf(sel.id), x = ev && (ev.topics || []).find(y => y.id === e.target.dataset.topicDone);
    if (x) change(() => { x.done = e.target.checked; });
    return;
  }
  if (e.target.dataset.lskip) {
    const l = plan.lessons.find(x => x.id === e.target.dataset.lskip), date = addDays(shownMonday(), sel.day);
    if (l) change(() => { const set = new Set(l.skip || []); e.target.checked ? set.add(date) : set.delete(date); l.skip = [...set].filter(x => x >= addDays(today(), -400)).sort(); });
    return;
  }
  if (e.target.dataset.offered) {
    const s = subj(sel.id), k = e.target.dataset.offered;
    if (s) change(() => { const set = new Set(s.offered || []); e.target.checked ? set.add(k) : set.delete(k); s.offered = [...set].sort(); });
    return;
  }
  if (e.target.dataset.lterm) {
    const [lid, tid] = e.target.dataset.lterm.split('|'), l = plan.lessons.find(x => x.id === lid);
    if (l) change(() => { const set = new Set(l.terms || []); e.target.checked ? set.add(tid) : set.delete(tid); l.terms = terms().map(x => x.id).filter(id => set.has(id)); });
    return;
  }
  if (f === 'folder' && sel && sel.kind === 'deck') {
    const k = deckOf(sel.id), v = cleanFolder(e.target.value);
    if (k) { change(() => { k.folder = v; }); settings.learnFolder = v; saveSettings(); }
    return;
  }
  if (!f || !sel) return;
  const obj = sel.kind === 'task' ? plan.tasks.find(x => x.id === sel.id) : sel.kind === 'event' ? plan.events.find(x => x.id === sel.id)
    : sel.kind === 'grade' ? grades().find(x => x.id === sel.id) : sel.kind === 'appt' ? appts().find(x => x.id === sel.id) : sel.kind === 'deck' ? deckOf(sel.id) : subj(sel.id);
  if (!obj) return;
  const v = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
  change(() => { obj[f] = f === 'every' ? clamp(Math.round(+v) || 1, 1, 99) : f === 'minutes' ? clamp(Math.round(+v) || 90, 5, 600) : f === 'weight' ? +v || 1 : f === 'prepMinutes' ? (+v > 0 ? Math.round(+v) : '') : typeof v === 'string' && f !== 'notes' ? v.trim() : v; });
});
$('#details').addEventListener('click', e => {
  if (sel && sel.kind === 'appt' && apptClick(e)) return;
  const a = e.target.closest('[data-assign]');
  if (a) {
    const {day, period} = sel, date = addDays(shownMonday(), day), l = lessonAt(day, period, date, false);
    const others = plan.lessons.some(x => x.day === day && x.period === period);
    if (l && weeklyArea(l.group)) { setPick(l, date, plannedOn(l, date).picked && (plannedOn(l, date).subject || {}).id === a.dataset.assign ? null : a.dataset.assign); return; }
    change(() => {
      // Clicking the same subject again clears it (an elective slot stays, only the choice goes).
      if (l && l.subject === a.dataset.assign) { if (l.group) l.subject = ''; else plan.lessons = plan.lessons.filter(x => x !== l); }
      else if (l) l.subject = a.dataset.assign;
      // A new lesson next to lessons of other terms applies to the terms of the week shown.
      else plan.lessons.push({id: uid(), day, period, subject: a.dataset.assign, room: '', terms: others ? termsOn(date).map(x => x.id) : []});
    });
    return;
  }
  const mode = e.target.closest('[data-area-mode]');
  if (mode) {
    const l = lessonAt(sel.day, sel.period, addDays(shownMonday(), sel.day), false); if (!l || !l.group) return;
    change(() => { plan.areas = {...(plan.areas || {}), [l.group]: {...areaOf(l.group), weekly: mode.dataset.areaMode === '1'}}; });
    return;
  }
  if (e.target.closest('[data-pick-off],[data-pick-fixed],[data-pick-clear]')) {
    const date = addDays(shownMonday(), sel.day), l = lessonAt(sel.day, sel.period, date, false); if (!l) return;
    if (e.target.closest('[data-pick-off]')) setPick(l, date, plannedOn(l, date).off ? null : OFF);
    else if (e.target.closest('[data-pick-clear]')) setPick(l, date, null);
    else { const id = (plannedOn(l, date).subject || {}).id; change(() => { l.subject = id; l.everyWeek = true; if (l.picks) delete l.picks[date]; }); }
    return;
  }
  const ld = e.target.closest('[data-ldel]');
  if (ld) { change(() => { plan.lessons = plan.lessons.filter(x => x.id !== ld.dataset.ldel); }); return; }
  if (e.target.closest('[data-ladd]')) {
    const {day, period} = sel, date = addDays(shownMonday(), day), cur = lessonAt(day, period, date);
    const used = new Set(plan.lessons.filter(x => x.day === day && x.period === period).flatMap(x => x.terms || []));
    const free = terms().find(x => !used.has(x.id) && x.to >= date) || terms().find(x => !used.has(x.id));
    const first = !plan.lessons.some(x => x.day === day && x.period === period);
    change(() => plan.lessons.push({id: uid(), day, period, subject: '', group: cur ? cur.group || '' : '', room: '', terms: !first && free ? [free.id] : []}));
    return;
  }
  const tdel = e.target.closest('[data-topic-del]');
  if (tdel && sel && sel.kind === 'event') { const ev = eventOf(sel.id); change(() => { ev.topics = (ev.topics || []).filter(x => x.id !== tdel.dataset.topicDel); }); return; }
  const sdel = e.target.closest('[data-sess-del]');
  if (sdel) { change(() => { plan.study = sessions().filter(x => x.id !== sdel.dataset.sessDel); }); return; }
  if (e.target.closest('[data-plan-study]') && sel && sel.kind === 'event') {
    const ev = eventOf(sel.id); if (!ev) return;
    const r = planStudy(ev);
    change(() => { plan.study = r.list; });
    toast(r.made ? t('study.planned', {n: r.made}) : t('study.noDays'));
    return;
  }
  const gf = e.target.closest('[data-grade-for]');
  if (gf) {
    const ev = plan.events.find(y => y.id === gf.dataset.gradeFor); if (!ev) return;
    let g = grades().find(x => x.event === ev.id);
    if (!g) {
      g = {id: uid(), subject: ev.subject || '', value: '', cat: gradeCfg().cats[0].id, date: ev.date || today(), title: ev.title || t('type.' + ev.type), weight: 1, notes: '', event: ev.id};
      change(() => { plan.grades = [...grades(), g]; });
    }
    sel = {kind: 'grade', id: g.id}; setView('grades');
    setTimeout(() => { const i = $('#details [data-f="value"]'); if (i) i.focus(); }, 0);
    return;
  }
  if (e.target.closest('[data-copy-week]')) {
    const ev = plan.events.find(y => y.id === sel.id); if (!ev || !validIso(ev.date)) return;
    const copy = {...ev, id: uid(), date: addDays(ev.date, 7)};
    change(() => plan.events.push(copy));
    sel = {kind: 'event', id: copy.id}; renderAll(); toast(t('toast.copiedWeek', {date: fmtDate(copy.date)}));
    return;
  }
  const c = e.target.closest('[data-color]');
  if (c && sel && sel.kind === 'appt') { const a = appts().find(x => x.id === sel.id); if (a) change(() => { a.color = c.dataset.color; }); return; }
  if (c && sel && sel.kind === 'subject') { const s = subj(sel.id); change(() => { s.color = c.dataset.color; }); return; }
  if (e.target.closest('[data-next-lesson]')) { const x = plan.tasks.find(y => y.id === sel.id); change(() => { x.due = nextLesson(x.subject); }); }
});
/* The choice of a weekly elective slot for one date (null = none); old choices are dropped after a year. */
function setPick(l, date, id) {
  change(() => {
    const picks = {};
    for (const [k, v] of Object.entries(l.picks || {})) if (k >= addDays(today(), -400)) picks[k] = v;
    if (id) picks[date] = id; else delete picks[date];
    l.picks = picks;
  });
}
/* Clicks in the details of an appointment: weekdays of a weekly repeat, and one occurrence on its own
   (delete just this one, delete from here on, change just this one, change from here on). */
function apptClick(e) {
  const a = appts().find(x => x.id === sel.id); if (!a) return false;
  const b = e.target.closest('[data-appt-wd],[data-appt-skip],[data-appt-unskip],[data-appt-cut],[data-appt-detach],[data-appt-split]'); if (!b) return false;
  const d = b.dataset;
  if (d.apptWd != null) {
    const i = +d.apptWd, set = new Set(apptDays(a));
    if (set.has(i)) { if (set.size > 1) set.delete(i); } else set.add(i);
    change(() => { a.days = [...set].sort(); });
  } else if (d.apptSkip) {
    change(() => { a.skip = [...new Set([...(a.skip || []), d.apptSkip])].sort(); });
    toast(t('appt.deletedOne'));
  } else if (d.apptUnskip) {
    change(() => { a.skip = (a.skip || []).filter(x => x !== d.apptUnskip); if (!a.skip.length) delete a.skip; });
  } else if (d.apptCut) {
    change(() => { a.until = addDays(d.apptCut, -1); a.skip = (a.skip || []).filter(x => x < d.apptCut); });
    sel = {kind: 'appt', id: a.id}; renderAll(); toast(t('appt.deletedFrom'));
  } else if (d.apptDetach) {
    const day = d.apptDetach, one = {...a, id: uid(), date: day, repeat: '', dateTo: '', series: a.id};
    for (const k of ['until', 'every', 'days', 'skip']) delete one[k];
    change(() => { a.skip = [...new Set([...(a.skip || []), day])].sort(); plan.appts = [...appts(), one]; });
    sel = {kind: 'appt', id: one.id, day}; renderAll(); toast(t('appt.detached'));
  } else if (d.apptSplit) {
    const day = d.apptSplit, rest = {...a, id: uid(), date: day, skip: (a.skip || []).filter(x => x >= day)};
    if (!rest.skip.length) delete rest.skip;
    // The new series starts on an occurrence, so a repeat every n days / weeks / months keeps its rhythm.
    change(() => { a.until = addDays(day, -1); a.skip = (a.skip || []).filter(x => x < day); plan.appts = [...appts(), rest]; });
    sel = {kind: 'appt', id: rest.id, day}; renderAll(); toast(t('appt.splitDone'));
  }
  return true;
}
function deleteSel() {
  if (!sel) return;
  if (sel.kind === 'file') return Files.deleteSelected();
  if (sel.kind === 'appt') { const id = sel.id; change(() => { plan.appts = appts().filter(x => x.id !== id); }); sel = null; renderAll(); return; }
  if (sel.kind === 'cell') { const l = lessonAt(sel.day, sel.period, addDays(shownMonday(), sel.day), false); if (l) change(() => { plan.lessons = plan.lessons.filter(x => x !== l); }); return; }
  if (sel.kind === 'deck') {
    const k = deckOf(sel.id); if (!k) return;
    if (k.cards.length && !confirm(t('learn.deleteAsk', {name: k.name, n: k.cards.length}))) return;
    if (drill && drill.decks.includes(k.id)) drill = null;
    change(() => { plan.decks = decks().filter(x => x !== k); });
    sel = null; renderAll(); return;
  }
  if (sel.kind === 'subject') {
    const used = plan.lessons.some(l => l.subject === sel.id) || plan.tasks.some(x => x.subject === sel.id) || plan.events.some(x => x.subject === sel.id);
    if (used && !confirm(t('confirm.deleteSubject'))) return;
    const id = sel.id;
    change(() => { plan.subjects = plan.subjects.filter(s => s.id !== id); plan.lessons = plan.lessons.filter(l => l.subject !== id); });
  } else {
    const key = sel.kind === 'task' ? 'tasks' : sel.kind === 'grade' ? 'grades' : 'events', id = sel.id;
    change(() => { plan[key] = plan[key].filter(x => x.id !== id); if (key === 'events') plan.study = sessions().filter(x => x.event !== id); });
  }
  sel = null; renderAll();
}
/* Arrow keys move through the timetable. */
function moveCell(dx, dy) {
  if (!sel || sel.kind !== 'cell') { sel = {kind: 'cell', day: 0, period: 0}; }
  else {
    const day = clamp(sel.day + dx, 0, plan.days - 1);
    sel = {kind: 'cell', day, period: clamp(sel.period + dy, 0, periodsOn(day) - 1)};
  }
  renderView(); renderDetails();
}

/* ================= Files: import, backup, calendar, print ================= */
let toastT;
function toast(msg) { const n = $('#toast'); n.textContent = msg; n.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => n.classList.remove('show'), 2600); }
function download(text, name, type) { const a = Object.assign(document.createElement('a'), {href: URL.createObjectURL(new Blob([text], {type})), download: name}); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }
async function exportText(name, filter, ext, text, mime) {
  try {
    if (invoke) { const p = await invoke('export_file', {suggestedName: name, filterName: filter, ext, content: text}); if (p) toast(t('toast.exported', {path: p})); }
    else download(text, name, mime);
  } catch (e) { toast(t('toast.saveFail', {e})); }
}
const exportBackup = () => exportText(`Plan ${today()}.plan`, 'Plan Studio', 'plan', JSON.stringify({...plan, calendars: undefined, calCache: undefined}, null, 1), 'application/json');
/* The timetable of the coming weeks as single lessons — with terms, week types, holidays, cancelled days and the
   choices of elective slots (slots without a choice are left out). For the calendar export. */
function lessonOccurrences(weeks, from = today()) {
  const out = [];
  for (let i = 0; i < weeks * 7; i++) {
    const date = addDays(from, i), w = weekday(date);
    if (w >= plan.days) continue;
    plan.periods.slice(0, periodsOn(w)).forEach((p, period) => lessonsAt(w, period, date).forEach(l => {
      const c = choiceOn(l, date);
      if (c.off || !c.subject) return;
      const tm = timeOf(l, p);
      out.push({id: `${l.id}-${date}`, date, start: tm.start, end: tm.end, title: c.subject.name, room: roomFor(l, date, c).room, teacher: c.sub ? subText(c) : c.subject.teacher || ''});
    }));
  }
  return out;
}
async function exportIcs() {
  if (!invoke) return toast(t('toast.appOnly'));
  const lessonEvents = settings.icsWeeks > 0 ? lessonOccurrences(settings.icsWeeks) : [];
  const ics = await invoke('plan_ics', {plan: {...plan, calendars: undefined, calCache: undefined, lessonEvents}, lang, tasks: !!settings.icsTasks});
  exportText(lang === 'de' ? 'Schule.ics' : 'School.ics', t('ui.calendar'), 'ics', ics, 'text/calendar');
}
async function importPlan(file) {
  let f = file;
  if (!f) {
    if (invoke) { try { f = await invoke('import_file'); } catch (e) { return toast(String(e)); } if (!f) return; }
    else { const inp = $('#fileIn'); inp.value = ''; inp.onchange = async () => { const x = inp.files[0]; if (x) importPlan({name: x.name, content: await x.text()}); }; inp.click(); return; }
  }
  let p; try { p = JSON.parse(f.content); } catch (e) { p = null; }
  if (!validPlan(p)) return toast(t('toast.notPlan', {name: f.name}));
  if (!(await ask(t('confirm.import', {name: f.name})))) return;
  change(() => { plan = {...p, calendars: plan.calendars, calCache: plan.calCache}; });
  sel = null; renderAll(); toast(t('toast.imported'));
}
async function ask(message) { return invoke ? invoke('confirm', {title: t('confirm.title'), message, okLabel: t('confirm.ok'), cancelLabel: t('confirm.cancel')}) : confirm(message); }
function print() { const v = settings.view; if (v !== 'week' && v !== 'tasks' && v !== 'events' && !isCalView(v)) setView('week'); setTimeout(() => invoke ? invoke('print_page').catch(e => toast(String(e))) : window.print(), 200); }

/* ================= Actions, menus, shortcuts ================= */
function setView(v) { if (settings.life) { settings.life = false; applyLife(); } settings.view = v; settings[isCalView(v) ? 'lastCal' : 'lastSchool'] = v; if (isLearnView(v)) settings.lastLearn = v; if (sel && sel.kind === 'cell' && v !== 'week') sel = null; saveSettings(); renderAll(); }
/* ================= AI for school (ai.js) ================= */
/* Plan Studio asks Claude itself now (before: through Agent Studio). Homework and dates can be entered in your own
   words ("Maths p. 34 by Thursday") — Claude reads them and sends back entries, which you take over with one click;
   a study plan for the next exams, with topics from your files in the school folder; cards for a deck. */
/* What Claude needs to know to turn a sentence into entries. */
function agentContext() {
  const d = today();
  return t('agent.ctx', {date: d, day: fmtDate(d, {weekday: 'long'}), subjects: plan.subjects.map(s => s.name).join(', ') || '—'});
}
const subjectByName = name => {
  const n = String(name || '').trim().toLowerCase(); if (!n) return '';
  const s = plan.subjects.find(x => x.name.toLowerCase() === n) || plan.subjects.find(x => x.name.toLowerCase().startsWith(n) || n.startsWith(x.name.toLowerCase()));
  return s ? s.id : '';
};
/* Entries Claude sent back (studio-result block): {tasks: [{title, subject, due}], events: [{type, title, subject, date, time}]}. */
function agentEntries(r) {
  const x = r && r.data; if (!x || typeof x !== 'object') return null;
  const tasks = (Array.isArray(x.tasks) ? x.tasks : []).filter(e => e && (e.title || e.subject)).map(e => {
    const subject = subjectByName(e.subject);
    return {id: uid(), title: String(e.title || '').slice(0, 300), subject, due: validIso(e.due) ? e.due : subject ? nextLesson(subject) : '', done: false, notes: ''};
  });
  const events = (Array.isArray(x.events) ? x.events : []).filter(e => e && validIso(e.date)).map(e => ({id: uid(), type: EVENT_TYPES.includes(e.type) && e.type !== 'class' ? e.type : 'other',
    subject: subjectByName(e.subject), title: String(e.title || '').slice(0, 300), date: e.date, time: /^\d\d:\d\d$/.test(e.time || '') ? e.time : '', notes: ''}));
  return tasks.length || events.length ? {tasks, events} : null;
}
function agentTake(r) {
  const x = agentEntries(r); if (!x) return false;
  change(() => { plan.tasks.push(...x.tasks); plan.events.push(...x.events); });
  toast(t('agent.added', {n: x.tasks.length + x.events.length}));
}

/* ================= Learning: flashcards and vocabulary ================= */
/* Decks of cards (front / back) or of vocabulary (language A / B), per subject and, if you like, for an exam. Learning
   goes by the Leitner system: a card you knew moves up a box and comes back later (after 1, 2, 4, 8, 16 days), one you
   didn't goes back to box 1 and comes again in the same round. Three ways to practise: turn over, type the answer, pick
   one of four. "Practise all" leaves the boxes alone. The minutes practised count as learned for the subject (Today). */
const BOX_DAYS = [0, 1, 2, 4, 8, 16];
const DRILL_MODES = ['flip', 'write', 'choice'], DRILL_DIRS = ['ab', 'ba', 'mix'];
const decks = () => plan.decks || [];
const deckOf = id => decks().find(x => x.id === id);
/* Folders: a deck's folder is a path like "Englisch/Unit 3" (subfolders split by "/"); folders without decks are kept
   in plan.deckFolders. Deleting a folder never deletes decks — they move up to the folder above. */
const cleanFolder = p => String(p || '').split('/').map(x => x.trim().slice(0, 60)).filter(Boolean).join('/');
const folderOf = k => cleanFolder(k.folder);
const folderName = p => p.split('/').pop();
const folderParent = p => p.split('/').slice(0, -1).join('/');
const inFolder = (p, f) => !f || p === f || p.startsWith(f + '/');
function allFolders() {
  const set = new Set();
  for (const p of [...(plan.deckFolders || []), ...decks().map(folderOf)].map(cleanFolder)) {
    const parts = p ? p.split('/') : [];
    parts.forEach((_, i) => set.add(parts.slice(0, i + 1).join('/')));
  }
  return [...set].sort((a, b) => a.localeCompare(b, undefined, {sensitivity: 'base', numeric: true}));
}
const subFolders = f => allFolders().filter(p => folderParent(p) === f);
const decksIn = (f, deep = false) => decks().filter(k => deep ? inFolder(folderOf(k), f) : folderOf(k) === f);
const FOLDER_ICON = '<svg class="ico-f" viewBox="0 0 24 24"><path d="M3 6.5a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';
/* Moves a deck into a folder ('' = no folder). */
function moveDeck(id, f) {
  const k = deckOf(id); f = cleanFolder(f); if (!k || folderOf(k) === f) return;
  change(() => { k.folder = f; });
  toast(t('learn.moved', {name: k.name, folder: f ? folderName(f) : t('learn.allDecks')}));
}
/* A new folder inside the one shown. */
function newFolder(parent = settings.learnFolder || '') {
  askName(t('learn.newFolder'), '', name => {
    const p = cleanFolder((parent ? parent + '/' : '') + name.replace(/\//g, '-'));
    if (!p) return;
    if (!allFolders().includes(p)) change(() => { plan.deckFolders = [...(plan.deckFolders || []), p]; });
    settings.learnFolder = p; settings.learnDeck = ''; saveSettings(); renderAll();
  });
}
/* Renaming a folder renames it in the path of every deck and subfolder in it. */
function renameFolder(f) {
  askName(t('learn.renameFolder'), folderName(f), name => {
    const to = cleanFolder((folderParent(f) ? folderParent(f) + '/' : '') + name.replace(/\//g, '-'));
    if (!to || to === f) return;
    const swap = p => p === f ? to : p.startsWith(f + '/') ? to + p.slice(f.length) : p;
    settings.learnFolder = swap(settings.learnFolder || ''); saveSettings();   // before redrawing, which drops unknown folders
    change(() => {
      decks().forEach(k => { if (inFolder(folderOf(k), f)) k.folder = swap(folderOf(k)); });
      plan.deckFolders = [...new Set((plan.deckFolders || []).map(cleanFolder).map(swap))];
    });
  });
}
/* Deleting a folder keeps its decks: they (and its subfolders) move up one level. */
function deleteFolder(f) {
  const up = folderParent(f), n = decksIn(f, true).length;
  const go = () => {
    const lift = p => p === f ? up : p.startsWith(f + '/') ? cleanFolder((up ? up + '/' : '') + p.slice(f.length + 1)) : p;
    if (inFolder(settings.learnFolder || '', f)) { settings.learnFolder = up; saveSettings(); }
    change(() => {
      decks().forEach(k => { if (inFolder(folderOf(k), f)) k.folder = lift(folderOf(k)); });
      plan.deckFolders = [...new Set((plan.deckFolders || []).map(cleanFolder).filter(p => p !== f).map(lift).filter(Boolean))];
    });
  };
  if (!n) return go();
  ask(t('learn.deleteFolderAsk', {name: folderName(f), n, up: up ? folderName(up) : t('learn.allDecks')})).then(ok => ok && go());
}
/* A small window asking for a name (Enter takes it). */
function askName(title, value, done) {
  modal(title, `<div class="ed-field"><input class="field-in" id="nameIn" value="${esc(value)}" placeholder="${esc(t('learn.folderPh'))}" style="width:100%"></div>
    <div class="import-foot"><span></span><button class="btn-sm primary" id="nameOk">${esc(t('learn.nameOk'))}</button></div>`);
  const inp = $('#nameIn'), ok = () => { const v = inp.value.trim(); if (!v) return inp.focus(); closeModal(); done(v); };
  $('#nameOk').onclick = ok;
  inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); ok(); } };
  setTimeout(() => { inp.focus(); inp.select(); }, 0);
}
/* The decks a drill target means: one deck (its id) or a folder with its subfolders ({folder}). */
const targetDecks = x => x && typeof x === 'object' ? decksIn(x.folder, true) : [deckOf(x)].filter(Boolean);
const cardDue = (c, d = today()) => !c.due || c.due <= d;
const dueCards = (k, d = today()) => k.cards.filter(c => cardDue(c, d));
const knownCards = k => k.cards.filter(c => (c.box || 0) >= 4).length;
const sideName = (k, b) => k.kind === 'vocab' ? ((b ? k.b : k.a) || t(b ? 'learn.langB' : 'learn.langA')) : t(b ? 'learn.back' : 'learn.front');
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
/* Answers are compared without case, punctuation, parts in brackets and umlaut spelling (ä = ae, ß = ss). */
const normAnswer = s => String(s || '').toLowerCase().normalize('NFC').replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
  .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[.!?¡¿"'„“”‚‘’«»…]/g, '').replace(/\s+/g, ' ').trim();
function editDistance(a, b) {
  let prev = Array.from({length: b.length + 1}, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
/* 'right', 'almost' (one typo in a longer answer) or 'wrong'. Each alternative of an answer counts ("house; home", "go / went"). */
function checkAnswer(typed, answer) {
  const x = normAnswer(typed); if (!x) return 'wrong';
  const opts = [answer, ...String(answer || '').split(/[;,/|]/)].map(normAnswer).filter(Boolean);
  if (opts.includes(x) || opts.includes(x.replace(/^to /, '')) || opts.map(o => o.replace(/^to /, '')).includes(x)) return 'right';
  return opts.some(o => o.length >= 5 && editDistance(o, x) <= 1) ? 'almost' : 'wrong';
}
/* A pasted list: one card per line, front and back split by a tab, " = ", " – ", " - ", ";" or ":" (the first one found,
   in this order) — as copied from Excel, Quizlet or a vocabulary list. */
function parseCards(text) {
  const seps = ['\t', ' = ', ' – ', ' — ', ' - ', ';', ' : ', ':'];
  return String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(l => {
    for (const s of seps) { const i = l.indexOf(s); if (i > 0) return {front: l.slice(0, i).trim(), back: l.slice(i + s.length).trim()}; }
    return null;
  }).filter(c => c && c.front && c.back);
}
const newCard = (front, back) => ({id: uid(), front: String(front).slice(0, 1000), back: String(back).slice(0, 1000), box: 0, due: '', right: 0, wrong: 0});
function newDeck(x = {}) {
  const k = {id: uid(), name: x.name || t('learn.newDeck'), kind: x.kind || 'cards', subject: x.subject || '', event: x.event || '',
    a: x.kind === 'vocab' ? t('learn.defA') : '', b: x.kind === 'vocab' ? t('learn.defB') : '', folder: cleanFolder(x.folder), cards: []};
  change(() => { plan.decks = [...decks(), k]; });
  openDeck(k.id);
  return k;
}
function openDeck(id) {
  settings.learnDeck = id || ''; settings.view = 'learn'; drill = null;
  if (id && deckOf(id)) settings.learnFolder = folderOf(deckOf(id));   // "back" goes to the deck's folder
  if (id) { sel = {kind: 'deck', id}; showDetails(); } else { if (sel && sel.kind === 'deck') sel = null; saveSettings(); }
  renderAll();
  if (id) setTimeout(() => $('#qFront') && $('#qFront').focus(), 0);
}
/* Box overview of a deck: how many cards are new, in boxes 1–3 and known (boxes 4–5). */
function boxBar(k) {
  const n = k.cards.length || 1, part = (f, cls) => { const c = k.cards.filter(f).length; return c ? `<i class="${cls}" style="width:${c / n * 100}%" title="${c}"></i>` : ''; };
  return `<div class="boxbar">${part(c => (c.box || 0) >= 4, 'b-known')}${part(c => c.box >= 1 && c.box < 4, 'b-learn')}${part(c => !c.box, 'b-new')}</div>`;
}
const boxDots = c => `<span class="boxdots" title="${esc(t('learn.boxN', {n: c.box || 0}))}">${[1, 2, 3, 4, 5].map(i => `<i class="${i <= (c.box || 0) ? 'on' : ''}"></i>`).join('')}</span>`;
function deckRow(k, d = today()) {
  const due = dueCards(k, d).length;
  return `<div class="row" data-deck="${k.id}">${chip(subj(k.subject))}<span class="grow">${folderOf(k) ? `<span class="meta">${esc(folderOf(k).replace(/\//g, ' › '))} › </span>` : ''}${esc(k.name)}</span>
    <span class="meta">${esc(t('learn.nDue', {n: due}))}</span>${due ? `<button class="btn-sm" data-learn="${k.id}">${esc(t('learn.go'))}</button>` : ''}</div>`;
}
/* Today: the decks with cards to repeat. */
function learnCard(d) {
  const list = decks().filter(k => dueCards(k, d).length && k.cards.length);
  if (!list.length) return '';
  const later = studyCfg().remind && settings.remindedOn === d && d === today();
  return `<div class="pcard"><h2>${esc(t('learn.today'))}<span>${later ? `<button class="btn-sm" data-remind-later title="${esc(t('remind.laterHint'))}">${esc(t('remind.later'))}</button> ` : ''}<button class="btn-sm" data-act="viewLearn">${esc(t('learn.all'))}</button></span></h2>${list.map(k => deckRow(k, d)).join('')}</div>`;
}

/* ----- Study reminders ----- */
/* Once a day at the chosen time (or when the app is started later that day) a notification says which decks have cards
   due, and which decks are for an exam in the next days and not known yet. Decks can be left out ("Remind me" in their
   details). "Later" in Today asks again in an hour. The reminder needs the app to be running (also minimised). */
function remindInfo(d = today()) {
  const cfg = studyCfg(), on = decks().filter(k => k.remind !== false && k.cards.length);
  const due = on.map(k => ({k, n: dueCards(k, d).length})).filter(x => x.n).sort((a, b) => b.n - a.n);
  const exams = cfg.remindExam ? on.map(k => ({k, ev: eventOf(k.event)})).filter(x => x.ev && validIso(x.ev.date) && x.ev.date >= d && dayDiff(d, x.ev.date) <= cfg.remindExam && knownCards(x.k) < x.k.cards.length)
    .sort((a, b) => a.ev.date.localeCompare(b.ev.date)) : [];
  return {due, exams, n: due.reduce((m, x) => m + x.n, 0)};
}
function remindText(r) {
  const names = r.due.slice(0, 3).map(x => `${x.k.name} (${x.n})`).join(', ') + (r.due.length > 3 ? ' …' : '');
  const ex = [...new Map(r.exams.map(x => [x.ev.id, x.ev])).values()].slice(0, 2).map(ev => t('remind.examLine', {what: ev.title || t('type.' + ev.type), subject: (subj(ev.subject) || {}).name || '', when: relDay(ev.date)}).replace(/\s+/g, ' ').trim());
  return {title: r.n ? t(r.n === 1 ? 'remind.title1' : 'remind.title', {n: r.n}) : t('remind.titleExam'), body: [r.n ? names : '', ...ex].filter(Boolean).join('\n')};
}
function notify(title, body) {
  toast(title);
  if (invoke) invoke('notify', {title, body}).catch(() => {});
  else if (window.Notification && Notification.permission === 'granted') try { new Notification(title, {body}); } catch (e) {}
}
function checkRemind(now = new Date()) {
  const cfg = studyCfg(); if (!booted || !plan || !cfg.remind) return false;
  const d = today();
  if (settings.remindedOn === d) return false;
  if (settings.remindSnooze ? now.getTime() < settings.remindSnooze : now.getHours() * 60 + now.getMinutes() < minutesOf(cfg.remindAt)) return false;
  const r = remindInfo(d);
  if (!r.n && !r.exams.length) return false;
  settings.remindedOn = d; settings.remindSnooze = 0; saveSettings();
  const m = remindText(r); notify(m.title, m.body);
  if (settings.view === 'today' && !typing()) renderView();
  return true;
}
function snoozeRemind() { settings.remindedOn = ''; settings.remindSnooze = Date.now() + 3600 * 1000; saveSettings(); toast(t('remind.snoozed')); renderView(); }

/* ----- A practice round ----- */
let drill = null;
function startDrill(target, all = false, ids = null, search = false) {
  const ks = targetDecks(target); if (!ks.length) return;
  const cards = ks.flatMap(k => k.cards);
  let list = ids ? cards.filter(c => ids.includes(c.id)) : all ? cards.slice() : ks.flatMap(k => dueCards(k));
  if (!list.length) { toast(t(cards.length ? 'learn.nothingDue' : ks.length > 1 || typeof target === 'object' ? 'learn.noCardsFolder' : 'learn.noCards')); return; }
  // Due cards: the ones already learning first, then new ones; at most 40 per round.
  list = ids || all ? shuffle(list) : [...shuffle(list.filter(c => c.box)), ...shuffle(list.filter(c => !c.box))].slice(0, 40);
  let mode = DRILL_MODES.includes(settings.learnMode) ? settings.learnMode : 'flip';
  if (mode === 'choice' && new Set(cards.map(c => normAnswer(c.back))).size < 3) { mode = 'flip'; toast(t('learn.choiceFew')); }
  const of = {}; ks.forEach(k => k.cards.forEach(c => { of[c.id] = k.id; }));
  drill = {target, decks: ks.map(k => k.id), of, all: all || !!ids, search, mode, dir: DRILL_DIRS.includes(settings.learnDir) ? settings.learnDir : 'ab', queue: list.map(c => c.id), pos: 0,
    seen: new Set(), seenBy: {}, again: {}, wrongIds: new Set(), right: 0, wrong: 0, started: Date.now(), snap: false, done: false};
  settings.view = 'learn';
  if (typeof target === 'object') { settings.learnDeck = ''; settings.learnFolder = target.folder; } else settings.learnDeck = target;
  saveSettings();
  prepCard(); renderAll();
}
const drillFolder = () => drill && typeof drill.target === 'object';
/* The deck of the card being asked (in a folder round, the cards come from several decks). */
const drillDeck = () => drill && deckOf(drill.of[drill.queue[drill.pos]] || drill.decks[0]);
const drillCard = () => { const k = drill && deckOf(drill.of[drill.queue[drill.pos]]); return k && k.cards.find(c => c.id === drill.queue[drill.pos]); };
/* Shows the next card: which side is asked, and the four answers to pick from. */
function prepCard() {
  const k = drillDeck(), c = drillCard();
  while (k && !c && drill.pos < drill.queue.length) { drill.pos++; if (drillCard()) return prepCard(); }
  if (!k || !drillCard()) return finishDrill();
  drill.rev = drill.dir === 'ba' || (drill.dir === 'mix' && Math.random() < 0.5);
  drill.shown = false; drill.result = null; drill.picked = null; drill.typed = '';
  if (drill.mode === 'choice') {
    const ans = drill.rev ? c.front : c.back, seen = new Set(drillAnswers(c).map(normAnswer)), others = [];
    // Wrong answers from the card's own deck first, then from the other decks of the round.
    const pool = [...shuffle(k.cards.filter(x => x !== c)), ...shuffle(drill.decks.filter(id => id !== k.id).flatMap(id => (deckOf(id) || {cards: []}).cards))];
    for (const o of pool) { const v = drill.rev ? o.front : o.back, n = normAnswer(v); if (!seen.has(n)) { seen.add(n); others.push(v); } if (others.length === 3) break; }
    drill.opts = shuffle([ans, ...others]);
  }
}
/* Known or not: the first answer to a card in a round moves it between the boxes; a wrong card comes again later. */
function drillAnswer(ok) {
  const c = drillCard(); if (!c) return;
  if (!drill.snap) { hist.back.push(JSON.stringify(plan)); if (hist.back.length > 100) hist.back.shift(); hist.fwd = []; drill.snap = true; }   // one undo step per round
  if (!drill.seen.has(c.id)) {
    drill.seen.add(c.id); ok ? drill.right++ : drill.wrong++;
    drill.seenBy[drill.of[c.id]] = (drill.seenBy[drill.of[c.id]] || 0) + 1;
    ok ? c.right = (c.right || 0) + 1 : c.wrong = (c.wrong || 0) + 1;
    if (!drill.all) { c.box = ok ? Math.min(5, (c.box || 0) + 1) : 1; c.due = addDays(today(), BOX_DAYS[c.box]); }
    c.last = today();
  }
  if (!ok) { drill.wrongIds.add(c.id); drill.again[c.id] = (drill.again[c.id] || 0) + 1; if (drill.again[c.id] <= 3) drill.queue.push(c.id); }
  persist();
  drill.pos++;
  prepCard(); renderView();
}
function finishDrill() {
  if (!drill || drill.done) return;
  drill.done = true;
  drill.minutes = Math.round((Date.now() - drill.started) / 60000);
  if (drill.seen.size && drill.minutes >= 1) {
    if (!drill.snap) { hist.back.push(JSON.stringify(plan)); hist.fwd = []; drill.snap = true; }
    // The time goes to the decks by how many of their cards were asked (each deck has its own subject and exam).
    const parts = Object.entries(drill.seenBy).map(([id, n]) => [deckOf(id), Math.round(drill.minutes * n / drill.seen.size)]).filter(([k, m]) => k && m >= 1);
    if (!parts.length) { const [id] = Object.entries(drill.seenBy).sort((a, b) => b[1] - a[1])[0] || []; if (deckOf(id)) parts.push([deckOf(id), drill.minutes]); }
    plan.studyLog = [...studyLog(), ...parts.map(([k, m]) => ({date: today(), subject: k.subject || '', event: k.event || '', minutes: m, deck: k.id}))].filter(l => l.date >= addDays(today(), -400));
    persist();
  }
}
/* Ending a round early: what was answered counts, then the summary. */
function stopDrill() {
  if (!drill) return;
  if (drill.done || !drill.seen.size) { drill = null; renderAll(); return; }
  finishDrill(); renderAll();
}
/* Every answer to the side asked: the card's own and those of the round's cards with the same question (a word with
   several translations, entered as several cards: "bank" → "Bank" and "bank" → "Ufer"). */
function drillAnswers(c) {
  const asked = x => normAnswer(drill.rev ? x.back : x.front), q = asked(c), side = x => drill.rev ? x.front : x.back;
  const more = drill.decks.flatMap(id => (deckOf(id) || {cards: []}).cards).filter(x => x !== c && q && asked(x) === q).map(side);
  const seen = new Set(), list = [];
  for (const a of [side(c), ...more]) { const n = normAnswer(a); if (n && !seen.has(n)) { seen.add(n); list.push(a); } }
  return list;
}
function drillCheck() {
  const c = drillCard(), inp = $('#drillIn'); if (!c || drill.result) return;
  drill.typed = inp ? inp.value : '';
  const rs = drillAnswers(c).map(a => checkAnswer(drill.typed, a));
  drill.result = rs.includes('right') ? 'right' : rs.includes('almost') ? 'almost' : 'wrong';
  renderView();
}
function drillPick(i) {
  const c = drillCard(); if (!c || drill.result || !drill.opts || i >= drill.opts.length) return;
  drill.picked = i; drill.result = drillAnswers(c).map(normAnswer).includes(normAnswer(drill.opts[i])) ? 'right' : 'wrong';
  renderView();
}
function drillHtml() {
  const k = drillDeck(); if (!k) { drill = null; return ''; }
  if (drill.done) {
    const n = drill.right + drill.wrong;
    return `<div class="drill"><div class="flash done"><div class="fl-q">${esc(t(drill.wrong ? 'learn.doneSome' : 'learn.doneAll'))}</div>
      <div class="fl-stats"><span class="badge ok">${esc(t('learn.nRight', {n: drill.right}))}</span><span class="badge${drill.wrong ? ' red' : ''}">${esc(t('learn.nWrong', {n: drill.wrong}))}</span>
        ${drill.minutes ? `<span class="badge">${esc(t('study.min', {n: drill.minutes}))}</span>` : ''}</div>
      ${n ? `<div class="prog"><i style="width:${Math.round(drill.right / n * 100)}%"></i></div>` : ''}
      <div class="meta">${esc(drill.all ? t('learn.allNote') : t('learn.nextDue', {n: targetDecks(drill.target).reduce((n, x) => n + dueCards(x).length, 0)}))}</div></div>
      <div class="drill-btns">${drill.wrongIds.size ? `<button class="btn-sm primary" data-dr="retry">${esc(t('learn.retry', {n: drill.wrongIds.size}))}</button>` : ''}
        <button class="btn-sm${drill.wrongIds.size ? '' : ' primary'}" data-dr="close">${esc(t(drill.search ? 'learn.backToSearch' : drillFolder() ? 'learn.backToFolder' : 'learn.backToDeck'))} <kbd>Enter</kbd></button></div></div>`;
  }
  const c = drillCard(), ask = drill.rev ? c.back : c.front, answers = drillAnswers(c), ans = answers.join('; ');
  // The whole answer is shown unless exactly it was typed (one of several translations, or without the part in brackets, is not all of it).
  const exact = answers.length === 1 && drill.typed.trim().replace(/\s+/g, ' ').toLowerCase() === ans.trim().replace(/\s+/g, ' ').toLowerCase();
  const total = drill.queue.length, pr = Math.round(drill.pos / total * 100);
  const askSide = sideName(k, drill.rev), ansSide = sideName(k, !drill.rev);
  let body = '', btns = '';
  if (drill.mode === 'flip') {
    body = drill.shown ? `<div class="fl-line"></div><div class="fl-side">${esc(ansSide)}</div><div class="fl-a">${esc(ans)}</div>` : '';
    btns = drill.shown ? `<button class="btn-sm no" data-dr="no">✗ ${esc(t('learn.no'))} <kbd>1</kbd></button><button class="btn-sm yes" data-dr="yes">✓ ${esc(t('learn.yes'))} <kbd>2</kbd></button>`
      : `<button class="btn-sm primary" data-dr="show">${esc(t('learn.show'))} <kbd>${esc(t('learn.space'))}</kbd></button>`;
  } else if (drill.mode === 'write') {
    const r = drill.result;
    body = `<div class="fl-line"></div><div class="fl-side">${esc(ansSide)}</div>` + (r
      ? `<div class="fl-typed ${r}">${esc(drill.typed || '—')}</div><div class="fl-verdict ${r}">${esc(t('learn.r.' + r))}</div>${r === 'right' && exact ? '' : `<div class="fl-a">${esc(ans)}</div>`}`
      : `<input class="field-in drill-in" id="drillIn" autocomplete="off" spellcheck="false" placeholder="${esc(t('learn.typePh'))}" value="${esc(drill.typed)}">`);
    btns = r ? `${r === 'wrong' ? `<button class="btn-sm" data-dr="override">${esc(t('learn.override'))}</button>` : r === 'almost' ? `<button class="btn-sm no" data-dr="notKnown">✗ ${esc(t('learn.notKnown'))} <kbd>1</kbd></button>` : ''}<button class="btn-sm primary" data-dr="next">${esc(t('learn.next'))} <kbd>Enter</kbd></button>`
      : `<button class="btn-sm" data-dr="dunno">${esc(t('learn.dunno'))}</button><button class="btn-sm primary" data-dr="check">${esc(t('learn.check'))} <kbd>Enter</kbd></button>`;
  } else {
    const ok = answers.map(normAnswer), right = i => ok.includes(normAnswer(drill.opts[i]));
    body = `<div class="fl-line"></div><div class="fl-side">${esc(ansSide)}</div><div class="choices">${drill.opts.map((o, i) => `<button class="choice${drill.result ? right(i) ? ' right' : i === drill.picked ? ' wrong' : '' : ''}" data-pick="${i}"${drill.result ? ' disabled' : ''}><kbd>${i + 1}</kbd><span>${esc(o)}</span></button>`).join('')}</div>`
      + (drill.result && answers.length > 1 ? `<div class="fl-a">${esc(ans)}</div>` : '');
    btns = drill.result ? `<button class="btn-sm primary" data-dr="next">${esc(t('learn.next'))} <kbd>Enter</kbd></button>` : '';
  }
  return `<div class="drill"><div class="drill-top"><button class="btn-sm" data-dr="stop" title="Esc">✕ ${esc(t('learn.stop'))}</button><span class="grow">${drill.search ? `${esc(t('learn.searchFor', {q: learnQuery.trim()}))} · ` : drillFolder() ? `${FOLDER_ICON} ${esc(drill.target.folder ? folderName(drill.target.folder) : t('learn.allDecks'))} · ` : ''}${chip(subj(k.subject))} ${esc(k.name)}${drill.all ? ` · ${esc(t('learn.practiceAll'))}` : ''}</span>
      <span class="meta">${esc(t('learn.pos', {i: Math.min(drill.pos + 1, total), n: total}))}</span><span class="badge ok">✓ ${drill.right}</span><span class="badge red">✗ ${drill.wrong}</span></div>
    <div class="prog"><i style="width:${pr}%"></i></div>
    <div class="flash${drill.mode === 'flip' && !drill.shown ? ' turn' : ''}"${drill.mode === 'flip' && !drill.shown ? ' data-dr="show"' : ''}><div class="fl-side">${esc(askSide)}${drill.again[c.id] ? ` · ${esc(t('learn.again'))}` : ''}</div><div class="fl-q">${esc(ask)}</div>${body}</div>
    <div class="drill-btns">${btns}</div></div>`;
}
/* Keys while practising: Space turns over, 1 / 2 (or ← / →) for not known / known, 1–4 picks, Enter checks and goes on
   (1 after an "almost" counts it as not known after all), Esc ends. */
function drillKey(e) {
  if (!drill || settings.view !== 'learn' || $('#modal').classList.contains('show') || e.ctrlKey || e.metaKey || e.altKey) return false;
  const k = e.key, inInput = e.target && e.target.id === 'drillIn';
  const go = fn => { e.preventDefault(); e.stopPropagation(); fn(); return true; };
  if (k === 'Escape') return go(stopDrill);
  if (drill.done) return k === 'Enter' ? go(() => { drill = null; renderAll(); }) : false;
  if (typing() && !inInput) return false;
  if (drill.mode === 'flip') {
    if (!drill.shown && (k === ' ' || k === 'Enter' || k === 'ArrowDown')) return go(() => { drill.shown = true; renderView(); });
    if (drill.shown && (k === '1' || k === 'ArrowLeft')) return go(() => drillAnswer(false));
    if (drill.shown && (k === '2' || k === 'ArrowRight' || k === ' ' || k === 'Enter')) return go(() => drillAnswer(true));
  } else if (drill.mode === 'write') {
    if (k === 'Enter') return go(() => drill.result ? drillAnswer(drill.result !== 'wrong') : drillCheck());
    if (drill.result === 'almost' && !inInput && (k === '1' || k === 'ArrowLeft')) return go(() => { drill.result = 'wrong'; drillAnswer(false); });
  } else {
    if (!drill.result && /^[1-4]$/.test(k)) return go(() => drillPick(+k - 1));
    if (drill.result && (k === 'Enter' || k === ' ')) return go(() => drillAnswer(drill.result !== 'wrong'));
  }
  return false;
}

/* ----- Study plans: every coming exam, test or talk with its plan, topics and sessions ----- */
VIEWS.plans = function () {
  const d = today(), list = plan.events.filter(e => STUDY_TYPES.includes(e.type) && validIso(e.date) && e.date >= d).sort((a, b) => a.date.localeCompare(b.date));
  const week = learnedSince(mondayOf(d)), total = Object.values(week).reduce((a, b) => a + b, 0);
  const card = e => {
    const ss = sessions().filter(x => x.event === e.id), open = ss.filter(x => !x.done), pr = topicProgress(e), s = subj(e.subject);
    const done = ss.filter(x => x.done).reduce((n, x) => n + x.minutes, 0), all = ss.reduce((n, x) => n + x.minutes, 0);
    const ks = decks().filter(k => k.event === e.id || (!k.event && e.subject && k.subject === e.subject));
    return `<div class="pcard plan-card"><h2 class="plan-head" data-event="${e.id}">${typeBadge(e.type)}${chip(s)}<span class="grow">${esc(e.title || (s || {}).name || t('type.' + e.type))}</span>${dueBadge(e.date, false)}</h2>
      <div class="meta">${esc(fmtDate(e.date))}${e.time ? ' · ' + esc(e.time) : ''}${all ? ' · ' + esc(t('plans.minutes', {done, all})) : ''}${pr != null ? ' · ' + esc(t('plans.topics', {p: pr})) : ''}</div>
      ${all ? `<div class="prog"><i style="width:${Math.round(done / all * 100)}%"></i></div>` : ''}
      ${open.length ? open.slice(0, 6).map(studyRow).join('') + (open.length > 6 ? `<div class="meta">${esc(t('plans.more', {n: open.length - 6}))}</div>` : '') : `<div class="empty-s">${esc(t(ss.length ? 'plans.allDone' : 'plans.noPlan'))}</div>`}
      <p class="pick-btns"><button class="btn-sm primary" data-plan-for="${e.id}">${esc(t(ss.length ? 'study.replan' : 'study.makePlan'))}</button>
        ${ks.map(k => `<button class="btn-sm" data-open-deck="${k.id}">🗂 ${esc(k.name)}${dueCards(k).length ? ` (${dueCards(k).length})` : ''}</button>`).join('')}
        <button class="btn-sm" data-deck-for="${e.id}">${esc(t('learn.deckFor'))}</button></p></div>`;
  };
  return `<div class="view-title"><h1>${esc(t('view.plans'))}</h1><span class="sub">${esc(t('plans.hint'))}</span></div>
    <p class="pick-btns"><button class="btn-sm" data-act="newEvent">${esc(t('plans.newExam'))}</button><button class="btn-sm" data-act="agentStudy">${esc(t('a.agentStudy'))}</button><button class="btn-sm" data-act="studySettings">${esc(t('a.studySettings'))}</button></p>
    <div class="cards">${total ? `<div class="pcard"><h2>${esc(t('study.week', {n: total}))}</h2><div class="study-bars">${Object.entries(week).sort((a, b) => b[1] - a[1]).map(([sid, n]) => { const x = subj(sid) || {name: t('ui.noSubject'), color: '#888'};
      return `<div class="sb-row"><span class="sb-name">${esc(x.name)}</span><span class="sb-bar"><i style="width:${Math.round(n / Math.max(...Object.values(week)) * 100)}%;background:${x.color}"></i></span><span class="meta">${esc(t('study.min', {n}))}</span></div>`; }).join('')}</div></div>` : ''}
    ${list.map(card).join('') || `<div class="empty-s">${esc(t('plans.none'))}</div>`}</div>`;
};

/* ----- The Learn view: all decks, or one deck with its cards ----- */
VIEWS.learn = function () {
  if (drill) return drillHtml();
  const k = deckOf(settings.learnDeck), d = today();
  const modeSel = `<select data-lset="learnMode" title="${esc(t('learn.mode'))}">${DRILL_MODES.map(m => `<option value="${m}"${(settings.learnMode || 'flip') === m ? ' selected' : ''}>${esc(t('learn.m.' + m))}</option>`).join('')}</select>`;
  if (!k) {
    if (!allFolders().includes(settings.learnFolder)) settings.learnFolder = '';
    const f = settings.learnFolder || '', list = decksIn(f), subs = subFolders(f);
    const deep = decksIn(f, true), fdue = deep.reduce((n, x) => n + dueCards(x, d).length, 0);
    // Breadcrumb: All decks › Englisch › Unit 3 — each part opens that folder and takes dropped decks.
    const parts = f ? f.split('/') : [];
    const crumbs = `<div class="crumbs"><button class="crumb${f ? '' : ' cur'}" data-folder-go="" data-drop-folder="">${esc(t('learn.allDecks'))}</button>${parts.map((x, i) => {
      const path = parts.slice(0, i + 1).join('/');
      return `<span class="crumb-sep">›</span><button class="crumb${path === f ? ' cur' : ''}" data-folder-go="${esc(path)}" data-drop-folder="${esc(path)}">${esc(x)}</button>`; }).join('')}</div>`;
    const folderCard = p => { const ks = decksIn(p, true), n = ks.reduce((m, x) => m + x.cards.length, 0), due = ks.reduce((m, x) => m + dueCards(x, d).length, 0), sf = subFolders(p).length;
      return `<div class="pcard deck-card folder-card" data-folder-go="${esc(p)}" data-drop-folder="${esc(p)}"><h2><span>${FOLDER_ICON} ${esc(t('learn.folder'))}</span>
          ${due && n ? `<button class="btn-sm primary" data-learn-folder="${esc(p)}">${esc(t('learn.goN', {n: Math.min(due, 40)}))}</button>` : ''}</h2>
        <div class="deck-name">${esc(folderName(p))}</div>
        <div class="meta">${esc([sf ? t(sf === 1 ? 'learn.nSub1' : 'learn.nSubs', {n: sf}) : '', t(ks.length === 1 ? 'learn.nDeck1' : 'learn.nDecks', {n: ks.length}), t(n === 1 ? 'learn.nCard1' : 'learn.nCards', {n}), t('learn.nDue', {n: due})].filter(Boolean).join(' · '))}</div></div>`; };
    if (learnQuery.trim()) return learnTop() + `<div id="learnBody">${searchHtml()}</div>`;
    return learnTop() + `<div id="learnBody">
      ${allFolders().length ? crumbs : ''}
      <div class="quick"><input class="field-in title-in" id="qTitle" placeholder="${esc(t('learn.deckPh'))}">
        <select id="qKind">${['cards', 'vocab'].map(x => `<option value="${x}"${settings.learnKind === x ? ' selected' : ''}>${esc(t('learn.kind.' + x))}</option>`).join('')}</select>
        <select id="qSubject">${subjectOptions('')}</select><button class="btn-sm primary" id="qAdd">${esc(t('learn.create'))}</button>
        <button class="btn-sm" data-folder-new>${FOLDER_ICON} ${esc(t('learn.newFolder'))}</button>
        ${f ? `<button class="btn-sm" data-learn-folder="${esc(f)}"${fdue ? '' : ' disabled'}>${esc(t('learn.goFolder', {n: Math.min(fdue, 40)}))}</button>` : ''}</div>
      <div class="cards">${subs.map(folderCard).join('')}${list.map(x => { const due = dueCards(x, d).length, ev = eventOf(x.event);
        return `<div class="pcard deck-card" data-deck="${x.id}" draggable="true"><h2>${subj(x.subject) ? chip(subj(x.subject)) : `<span>${esc(t('learn.kind.' + (x.kind || 'cards')))}</span>`}
            ${due && x.cards.length ? `<button class="btn-sm primary" data-learn="${x.id}">${esc(t('learn.goN', {n: Math.min(due, 40)}))}</button>` : ''}</h2>
          <div class="deck-name">${esc(x.name)}${x.remind === false ? ` <span class="meta" title="${esc(t('remind.offDeck'))}">🔕</span>` : ''}</div>
          <div class="meta">${esc(t(x.cards.length === 1 ? 'learn.nCard1' : 'learn.nCards', {n: x.cards.length}))} · ${esc(t('learn.nKnown', {n: knownCards(x)}))}${ev && validIso(ev.date) ? ` · ${esc(t('learn.forEvent', {what: ev.title || t('type.' + ev.type), when: relDay(ev.date)}))}` : ''}</div>
          ${x.cards.length ? boxBar(x) : ''}</div>`; }).join('')}${subs.length || list.length ? '' : `<div class="empty-s">${esc(t(f ? 'learn.folderEmpty' : 'learn.none'))}</div>`}</div>
      ${allFolders().length && list.length ? `<p class="meta">${esc(t('learn.dragHint'))}</p>` : ''}</div>`;
  }
  const due = dueCards(k, d).length, ev = eventOf(k.event);
  return `<div class="view-title"><button class="btn-sm" data-deck-back>‹ ${esc(learnQuery.trim() ? t('learn.backToSearch') : folderOf(k) ? folderName(folderOf(k)) : t('learn.allDecks'))}</button><h1>${esc(k.name)}</h1>
      <span class="sub">${chip(subj(k.subject))} ${esc(t(k.cards.length === 1 ? 'learn.nCard1' : 'learn.nCards', {n: k.cards.length}))} · ${esc(t('learn.nDue', {n: due}))} · ${esc(t('learn.nKnown', {n: knownCards(k)}))}${ev && validIso(ev.date) ? ` · ${esc(t('learn.forEvent', {what: ev.title || t('type.' + ev.type), when: relDay(ev.date)}))}` : ''}</span></div>
    <div class="quick learn-go"><button class="btn-sm primary" data-learn="${k.id}"${due && k.cards.length ? '' : ' disabled'}>${esc(t('learn.goN', {n: Math.min(due, 40)}))}</button>
      <button class="btn-sm" data-learn-all="${k.id}"${k.cards.length ? '' : ' disabled'}>${esc(t('learn.practiceAll'))}</button>
      <button class="btn-sm" data-tu-match="${k.id}"${k.cards.length >= 3 ? '' : ' disabled'} title="${esc(t('tutor.tool.match.hint'))}">🧩 ${esc(t('tutor.tool.match'))}</button>
      ${modeSel}<select data-lset="learnDir" title="${esc(t('learn.dir'))}">${DRILL_DIRS.map(x => `<option value="${x}"${(settings.learnDir || 'ab') === x ? ' selected' : ''}>${esc(x === 'mix' ? t('learn.dirMix') : `${sideName(k, x === 'ba')} → ${sideName(k, x !== 'ba')}`)}</option>`).join('')}</select>
      ${k.cards.length ? boxBar(k) : ''}</div>
    <div class="quick"><input class="field-in title-in" id="qFront" placeholder="${esc(sideName(k, false))}"><input class="field-in title-in" id="qBack" placeholder="${esc(sideName(k, true))}">
      <button class="btn-sm primary" id="qAdd">${esc(t('ui.add'))}</button><button class="btn-sm" data-deck-import>${esc(t('learn.import'))}</button></div>
    ${k.cards.length ? `<table class="ctable"><tr><th>${esc(sideName(k, false))}</th><th>${esc(sideName(k, true))}</th><th>${esc(t('learn.box'))}</th><th></th></tr>
      ${k.cards.map(c => `<tr><td><input class="cin" data-card="${c.id}" data-side="front" value="${esc(c.front)}"></td><td><input class="cin" data-card="${c.id}" data-side="back" value="${esc(c.back)}"></td>
        <td class="meta" title="${esc(t('learn.stats', {r: c.right || 0, w: c.wrong || 0}))}">${boxDots(c)} ${esc(!c.box ? t('learn.new') : cardDue(c, d) ? t('learn.dueNow') : relDay(c.due))}</td>
        <td><button class="x" data-card-del="${c.id}" title="${esc(t('a.delete'))}">×</button></td></tr>`).join('')}</table>`
      : `<div class="empty-s">${esc(t('learn.empty'))}</div>`}`;
};
/* ----- Search over all decks: cards (front or back) and decks (name, subject, folder) ----- */
let learnQuery = '';
/* Compared without case, accents and umlaut spelling (ä = ae, ß = ss); every word typed has to be found. */
const foldText = s => String(s || '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');
const queryWords = q => foldText(q).split(' ').filter(Boolean);
function searchCards(q) {
  const words = queryWords(q); if (!words.length) return {decks: [], cards: []};
  const hit = (...xs) => { const s = foldText(xs.join('\n')); return words.every(w => s.includes(w)); };
  return {
    decks: decks().filter(k => hit(k.name, (subj(k.subject) || {}).name, folderOf(k))),
    cards: decks().flatMap(k => k.cards.filter(c => hit(c.front, c.back)).map(c => ({k, c})))
  };
}
/* The text with the words found marked (only where they appear as typed, ignoring case). */
function markWords(text, q) {
  const words = String(q).trim().split(/\s+/).filter(Boolean).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!words.length) return esc(text);
  return String(text).split(new RegExp(`(${words.join('|')})`, 'gi')).map((x, i) => i % 2 ? `<mark>${esc(x)}</mark>` : esc(x)).join('');
}
const deckPath = k => [...(folderOf(k) ? folderOf(k).split('/') : []), k.name].join(' › ');
function learnTop() {
  const f = settings.learnFolder || '';
  return `<div class="view-title"><h1>${esc(f ? folderName(f) : t('view.learn'))}</h1><span class="sub">${esc(f ? t('learn.folderHint') : t('learn.hint'))}</span></div>
    <div class="lsearch"><svg class="ico-f" viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5.5 5.5"/></svg>
      <input class="field-in" id="learnSearch" type="search" autocomplete="off" spellcheck="false" placeholder="${esc(t('learn.searchPh', {key: fmtKey(keyOf('searchCards') || 'Ctrl+F')}))}" value="${esc(learnQuery)}"></div>`;
}
const SEARCH_MAX = 200;
function searchHtml() {
  const q = learnQuery.trim(), r = searchCards(q), d = today();
  if (!r.decks.length && !r.cards.length) return `<div class="empty-s">${esc(t('learn.searchNone', {q}))}</div>`;
  const deckRows = r.decks.length ? `<div class="sect">${esc(t('learn.searchDecks', {n: r.decks.length}))}</div><div class="search-decks">${r.decks.map(k =>
    `<button class="search-deck" data-deck="${k.id}">${subj(k.subject) ? chip(subj(k.subject)) + ' ' : ''}<span>${markWords(deckPath(k), q)}</span><span class="meta">${esc(t(k.cards.length === 1 ? 'learn.nCard1' : 'learn.nCards', {n: k.cards.length}))}</span></button>`).join('')}</div>` : '';
  const shown = r.cards.slice(0, SEARCH_MAX);
  const cardRows = r.cards.length ? `<div class="sect search-head">${esc(t(r.cards.length === 1 ? 'learn.searchCard1' : 'learn.searchCards', {n: r.cards.length, m: new Set(r.cards.map(x => x.k.id)).size}))}
      <button class="btn-sm primary" data-search-drill>${esc(t('learn.searchDrill', {n: r.cards.length}))}</button></div>
    <table class="ctable search-table">${shown.map(({k, c}) => `<tr data-hit="${c.id}" data-hit-deck="${k.id}" title="${esc(t('learn.searchOpen'))}">
      <td>${markWords(c.front, q)}</td><td>${markWords(c.back, q)}</td><td class="meta">${esc(deckPath(k))}</td>
      <td class="meta">${boxDots(c)} ${esc(!c.box ? t('learn.new') : cardDue(c, d) ? t('learn.dueNow') : relDay(c.due))}</td></tr>`).join('')}</table>
    ${r.cards.length > SEARCH_MAX ? `<p class="meta">${esc(t('learn.searchMore', {n: r.cards.length - SEARCH_MAX}))}</p>` : ''}` : '';
  return deckRows + cardRows;
}
function setLearnQuery(q) {
  learnQuery = q;
  const body = $('#learnBody');
  if (body && !drill && settings.view === 'learn' && !deckOf(settings.learnDeck)) body.outerHTML = `<div id="learnBody">${learnQuery.trim() ? searchHtml() : ''}</div>`;
  if (!learnQuery.trim()) renderView();
}
/* Opens a found card in its deck, scrolled into view and marked. */
function openHit(deckId, cardId) {
  openDeck(deckId);
  setTimeout(() => {
    const inp = $(`.cin[data-card="${cardId}"]`); if (!inp) return;
    const row = inp.closest('tr'); row.classList.add('hit-row'); row.scrollIntoView({block: 'center'});
    inp.focus();
  }, 0);
}
/* Ctrl+F: the search field of Learn (not during a practice round). */
function focusSearch() {
  if (drill && !drill.done) { toast(t('learn.searchBusy')); return; }
  drill = null; settings.learnDeck = ''; if (sel && sel.kind === 'deck') sel = null;
  setView('learn');
  const inp = $('#learnSearch'); if (inp) { inp.focus(); inp.select(); }
}
/* The deck in the details panel: name, kind, subject, languages, exam; import, export, cards from Claude, delete. */
function deckDetails(box, field) {
  const k = deckOf(sel.id); if (!k) return;
  const d = today(), exams = plan.events.filter(e => STUDY_TYPES.includes(e.type) && validIso(e.date) && (e.date >= d || e.id === k.event)).sort((a, b) => a.date.localeCompare(b.date));
  box.innerHTML = `<div class="sect">${esc(t('learn.deck'))}</div>
    ${field('ui.name', `<input class="field-in" data-f="name" value="${esc(k.name)}">`)}
    ${field('learn.kindL', `<select data-f="kind">${['cards', 'vocab'].map(x => `<option value="${x}"${(k.kind || 'cards') === x ? ' selected' : ''}>${esc(t('learn.kind.' + x))}</option>`).join('')}</select>`)}
    ${k.kind === 'vocab' ? field('learn.langs', `<div class="two"><input class="field-in" data-f="a" value="${esc(k.a || '')}" placeholder="${esc(t('learn.langA'))}"><input class="field-in" data-f="b" value="${esc(k.b || '')}" placeholder="${esc(t('learn.langB'))}"></div>`) : ''}
    ${field('ui.subject', `<select data-f="subject">${subjectOptions(k.subject)}</select>`)}
    ${field('learn.folder', `<input class="field-in" data-f="folder" list="deckFolders" value="${esc(folderOf(k))}" placeholder="${esc(t('learn.noFolder'))}"><datalist id="deckFolders">${allFolders().map(p => `<option value="${esc(p)}">`).join('')}</datalist><div class="meta">${esc(t('learn.folderField'))}</div>`)}
    <label class="switch"><input type="checkbox" data-f="remind"${k.remind === false ? '' : ' checked'}><span></span>${esc(t('remind.deck'))}</label>
    ${field('learn.event', `<select data-f="event"><option value="">${esc(t('learn.noEvent'))}</option>${exams.map(e => `<option value="${e.id}"${e.id === k.event ? ' selected' : ''}>${esc(`${fmtDate(e.date)} · ${t('type.' + e.type)}${(subj(e.subject) || {}).name ? ' ' + subj(e.subject).name : ''}${e.title ? ' – ' + e.title : ''}`)}</option>`).join('')}</select><div class="meta">${esc(t('learn.eventHint'))}</div>`)}
    <p class="pick-btns"><button class="btn-sm" data-deck-import>${esc(t('learn.import'))}</button><button class="btn-sm" data-deck-export${k.cards.length ? '' : ' disabled'}>${esc(t('learn.export'))}</button>
      ${k.cards.some(c => c.box) ? `<button class="btn-sm" data-deck-reset>${esc(t('learn.reset'))}</button>` : ''}</p>
    ${invoke ? `<p><button class="btn-sm" data-deck-agent>${esc(t('learn.agent'))}</button></p><p class="meta">${esc(t('learn.agentHint'))}</p>` : ''}
    ${PTest.section({deck: k.id})}
    <p><button class="btn-sm danger-btn" data-act="deleteSel">${esc(t('learn.deleteDeck'))}</button></p>`;
}
function importCards(deckId) {
  const k = deckOf(deckId); if (!k) return;
  modal(t('learn.importTitle', {name: k.name}), `<p class="meta" style="margin-top:0">${esc(t('learn.importHint'))}</p>
    <textarea id="importText" class="import-text" spellcheck="false" placeholder="${esc(t('learn.importPh'))}" data-deck="${k.id}"></textarea>
    ${invoke ? `<div class="import-image"><button class="btn-sm" data-import-image="${k.id}"${imageBusy ? ' disabled' : ''}>${esc(t('learn.image'))}</button><span class="meta" id="importImageState">${esc(t(imageBusy ? 'learn.imageBusy' : 'learn.imageHint'))}</span></div>` : ''}
    <div class="import-foot"><span class="meta" id="importCount">${esc(t('learn.importN', {n: 0}))}</span><button class="btn-sm primary" data-import-go="${k.id}">${esc(t('learn.importGo'))}</button></div>`);
  setTimeout(() => $('#importText') && $('#importText').focus(), 0);
}
/* Vocabulary from images (Claude reads them): picked with "From image …", pasted (Cmd/Ctrl+V) or dropped onto the
   dialog. What Claude reads goes into the list as "front <Tab> back" to check and correct; if the dialog was closed
   meanwhile, the cards go straight into the deck. */
let imageBusy = false;
const importOpen = deckId => $('#modal').classList.contains('show') && $('#importText') && $('#importText').dataset.deck === deckId;
function imageState(on) {
  imageBusy = on;
  const b = $('[data-import-image]'), s = $('#importImageState');
  if (b) b.disabled = on;
  if (s) s.textContent = t(on ? 'learn.imageBusy' : 'learn.imageHint');
}
async function importImages(deckId, paths) {
  const k = deckOf(deckId); if (!k || !paths.length || imageBusy) return;
  imageState(true);
  let cards = null;
  try { cards = await AI.imageCards(k, paths); } finally { imageState(false); }
  if (!cards) return;
  if (importOpen(deckId)) {
    const ta = $('#importText'), lines = cards.map(c => `${c.front.replace(/[\t\n]+/g, ' ')}\t${c.back.replace(/[\t\n]+/g, ' ')}`).join('\n');
    ta.value = (ta.value.trim() ? ta.value.replace(/\s*$/, '\n') : '') + lines + '\n';
    $('#importCount').textContent = t('learn.importN', {n: parseCards(ta.value).length});
    toast(t('learn.imageRead', {n: cards.length}));
  } else {
    const n = addCards(deckId, cards);
    toast(t('learn.imported', {n, skip: cards.length - n}));
  }
}
async function importImageFiles(deckId, files) {
  const imgs = [...files].filter(f => /^image\//.test(f.type) || /\.(png|jpe?g|gif|webp)$/i.test(f.name || ''));
  if (!imgs.length) return false;
  const paths = [];
  for (const f of imgs) {
    const ext = (/\.(png|jpe?g|gif|webp)$/i.exec(f.name || '') || [])[1] || ({'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp'}[f.type] || 'png');
    try { paths.push(await invoke('ai_save_image', {name: 'image.' + ext.toLowerCase(), data: [...new Uint8Array(await f.arrayBuffer())]})); }
    catch (e) { toast(String(e)); }
  }
  if (paths.length) importImages(deckId, paths);
  return true;
}
$('#modalBody').addEventListener('paste', e => {
  const ta = $('#importText'); if (!invoke || !ta || !e.clipboardData) return;
  const files = [...e.clipboardData.files];
  if (files.some(f => /^image\//.test(f.type))) { e.preventDefault(); importImageFiles(ta.dataset.deck, files); }
});
$('#modalBody').addEventListener('dragover', e => { if ($('#importText') && invoke && [...(e.dataTransfer.items || [])].some(i => i.kind === 'file')) e.preventDefault(); });
$('#modalBody').addEventListener('drop', e => {
  const ta = $('#importText'); if (!invoke || !ta || !e.dataTransfer.files.length) return;
  e.preventDefault();
  importImageFiles(ta.dataset.deck, e.dataTransfer.files).then(ok => ok || toast(t('learn.imageNone')));
});
function addCards(deckId, list) {
  const k = deckOf(deckId); if (!k || !list.length) return 0;
  const have = new Set(k.cards.map(c => normAnswer(c.front) + '\n' + normAnswer(c.back)));
  const fresh = list.filter(c => !have.has(normAnswer(c.front) + '\n' + normAnswer(c.back))).map(c => newCard(c.front, c.back));
  if (fresh.length) change(() => { k.cards.push(...fresh); });
  return fresh.length;
}
$('#modalBody').addEventListener('input', e => { if (e.target.id === 'importText') $('#importCount').textContent = t('learn.importN', {n: parseCards(e.target.value).length}); });
$('#modalBody').addEventListener('click', async e => {
  const im = e.target.closest('[data-import-image]');
  if (im) { const paths = await invoke('ai_pick_images').catch(err => { toast(String(err)); return []; }); importImages(im.dataset.importImage, paths); return; }
  const b = e.target.closest('[data-import-go]'); if (!b) return;
  const list = parseCards($('#importText').value);
  if (!list.length) { toast(t('learn.importNone')); return; }
  const n = addCards(b.dataset.importGo, list);
  closeModal(); toast(t('learn.imported', {n, skip: list.length - n}));
});
/* Cards Claude sent back (studio-result block): {deck, cards: [{front, back}]}. */
function agentCardList(r) {
  const x = r && r.data; if (!x || typeof x !== 'object' || !Array.isArray(x.cards)) return null;
  const cards = x.cards.filter(c => c && c.front && c.back).map(c => ({front: String(c.front).trim(), back: String(c.back).trim()}));
  return cards.length ? {deck: String(x.deck || ''), cards} : null;
}
function agentTakeCards(r) {
  const x = agentCardList(r); if (!x) return false;
  let k = deckOf(x.deck) || decks().find(d => d.name.toLowerCase() === x.deck.toLowerCase());
  if (!k) k = newDeck({name: String(r.title || t('learn.newDeck')).slice(0, 80)});
  const n = addCards(k.id, x.cards);
  toast(t('learn.imported', {n, skip: x.cards.length - n}));
  openDeck(k.id);
}
view.addEventListener('click', e => {
  if (settings.view !== 'learn' && settings.view !== 'today') return;
  const dr = e.target.closest('[data-dr]');
  if (dr && drill) {
    const a = dr.dataset.dr;
    if (a === 'show') { drill.shown = true; renderView(); }
    else if (a === 'yes' || a === 'no') drillAnswer(a === 'yes');
    else if (a === 'check') drillCheck();
    else if (a === 'dunno') { drill.typed = ''; drill.result = 'wrong'; renderView(); }
    else if (a === 'override') { drill.result = 'right'; drillAnswer(true); }
    else if (a === 'notKnown') { drill.result = 'wrong'; drillAnswer(false); }
    else if (a === 'next') drillAnswer(drill.result !== 'wrong');
    else if (a === 'stop') stopDrill();
    else if (a === 'retry') startDrill(drill.target, true, [...drill.wrongIds], drill.search);
    else if (a === 'close') { drill = null; renderAll(); }
    return;
  }
  const pk = e.target.closest('[data-pick]');
  if (pk && drill) { drillPick(+pk.dataset.pick); return; }
  const go = e.target.closest('[data-learn]');
  if (go) { startDrill(go.dataset.learn); return; }
  if (e.target.closest('[data-remind-later]')) { snoozeRemind(); return; }
  const gf = e.target.closest('[data-learn-folder]');
  if (gf) { startDrill({folder: gf.dataset.learnFolder}); return; }
  if (e.target.closest('[data-folder-new]')) { newFolder(); return; }
  const fo = e.target.closest('[data-folder-go]');
  if (fo) { settings.learnFolder = fo.dataset.folderGo; settings.learnDeck = ''; if (sel && sel.kind === 'deck') sel = null; saveSettings(); renderAll(); return; }
  const all = e.target.closest('[data-learn-all]');
  if (all) { startDrill(all.dataset.learnAll, true); return; }
  if (e.target.closest('[data-deck-back]')) { openDeck(''); return; }
  if (e.target.closest('[data-deck-import]')) { importCards(settings.learnDeck); return; }
  if (e.target.closest('[data-search-drill]')) { const ids = searchCards(learnQuery).cards.map(x => x.c.id); startDrill({folder: ''}, true, ids, true); return; }
  const hit = e.target.closest('[data-hit]');
  if (hit) { openHit(hit.dataset.hitDeck, hit.dataset.hit); return; }
  const del = e.target.closest('[data-card-del]');
  if (del) { const k = deckOf(settings.learnDeck); if (k) change(() => { k.cards = k.cards.filter(c => c.id !== del.dataset.cardDel); }); return; }
  const dk = e.target.closest('[data-deck]');
  if (dk && !e.target.closest('input,select')) openDeck(dk.dataset.deck);
});
view.addEventListener('change', e => {
  if (settings.view !== 'learn') return;
  if (e.target.dataset.lset) { settings[e.target.dataset.lset] = e.target.value; saveSettings(); return; }
  if (e.target.id === 'qKind') { settings.learnKind = e.target.value; saveSettings(); return; }
  if (e.target.dataset.card) {
    // Card text saves without redrawing the list, so Tab goes on to the next field.
    const k = deckOf(settings.learnDeck), c = k && k.cards.find(x => x.id === e.target.dataset.card), v = e.target.value.trim();
    if (!c || !v || v === c[e.target.dataset.side]) { if (c && !v) e.target.value = c[e.target.dataset.side]; return; }
    hist.back.push(JSON.stringify(plan)); hist.fwd = [];
    c[e.target.dataset.side] = v.slice(0, 1000); persist();
  }
});
view.addEventListener('input', e => { if (e.target.id === 'learnSearch') setLearnQuery(e.target.value); });
view.addEventListener('keydown', e => {
  if (e.target.id === 'learnSearch' && e.key === 'Enter') { e.preventDefault(); const x = searchCards(learnQuery); if (x.cards.length) openHit(x.cards[0].k.id, x.cards[0].c.id); else if (x.decks.length) openDeck(x.decks[0].id); return; }
  if (e.key === 'Enter' && e.target.dataset.card) { e.preventDefault(); e.target.blur(); }
});
/* Dragging a deck onto a folder (or a part of the path at the top) moves it there. */
view.addEventListener('dragstart', e => {
  const dk = settings.view === 'learn' && e.target.closest && e.target.closest('[data-deck][draggable]');
  if (!dk) return;
  e.dataTransfer.setData('text/x-deck', dk.dataset.deck); e.dataTransfer.effectAllowed = 'move'; dk.classList.add('dragging');
});
view.addEventListener('dragend', () => $$('#view .dragging, #view .drop-on').forEach(x => x.classList.remove('dragging', 'drop-on')));
view.addEventListener('dragover', e => {
  const to = e.target.closest && e.target.closest('[data-drop-folder]');
  if (!to || !e.dataTransfer.types.includes('text/x-deck')) return;
  e.preventDefault(); e.dataTransfer.dropEffect = 'move';
  $$('#view .drop-on').forEach(x => x !== to && x.classList.remove('drop-on')); to.classList.add('drop-on');
});
view.addEventListener('drop', e => {
  const to = e.target.closest && e.target.closest('[data-drop-folder]'), id = e.dataTransfer.getData('text/x-deck');
  if (!to || !id) return;
  e.preventDefault(); moveDeck(id, to.dataset.dropFolder);
});
$('#details').addEventListener('click', e => {
  if (sel && sel.kind === 'appt' && apptClick(e)) return;
  const od = e.target.closest('[data-open-deck]');
  if (od) { openDeck(od.dataset.openDeck); return; }
  const nf = e.target.closest('[data-deck-for]'), ev = nf && eventOf(nf.dataset.deckFor);
  if (ev) { newDeck({name: [ev.title || t('type.' + ev.type), (subj(ev.subject) || {}).name].filter(Boolean).join(' · '), subject: ev.subject || '', event: ev.id}); return; }
  if (!sel || sel.kind !== 'deck') return;
  const k = deckOf(sel.id); if (!k) return;
  if (e.target.closest('[data-deck-import]')) importCards(k.id);
  else if (e.target.closest('[data-deck-export]')) exportText(`${k.name}.txt`, t('learn.textFile'), 'txt', k.cards.map(c => `${c.front.replace(/[\t\n]/g, ' ')}\t${c.back.replace(/[\t\n]/g, ' ')}`).join('\n') + '\n', 'text/plain');
  else if (e.target.closest('[data-deck-agent]')) AI.deckCards(k);
  else if (e.target.closest('[data-deck-reset]')) ask(t('learn.resetAsk', {name: k.name})).then(ok => ok && change(() => { k.cards.forEach(c => { c.box = 0; c.due = ''; }); }));
});

const A = {
  agentAdd: () => {
    const el = $('#agentIn'), text = el ? el.value.trim() : '';
    if (!text) { if (el) el.focus(); return; }
    AI.entries(text);
    el.value = '';
    toast(t('ai.working'));
  },
  agentStudy: () => { toast(t('ai.working')); AI.studyPlan(); },
  aiSettings: () => openSettings('ai'),
  studySettings: () => openSettings('study'),
  viewFiles: () => setView('files'),
  viewCoach: () => setView('coach'),
  viewTutor: () => setView('tutor'),
  viewPlans: () => setView('plans'),
  viewStudy: () => { if (!isLearnView(settings.view)) setView(isLearnView(settings.lastLearn) ? settings.lastLearn : 'learn'); },
  coachAnalyse: () => Coach.openAnalyse(),
  modeSchool: () => setView(settings.lastSchool && VIEWS[settings.lastSchool] && !isCalView(settings.lastSchool) ? settings.lastSchool : 'today'),
  modeCalendar: () => setView(isCalView(settings.lastCal) ? settings.lastCal : 'calMonth'),
  modeLife: () => setLife(),
  lifeToday: () => setLife('today'), lifeFood: () => setLife('food'), lifeGym: () => setLife('gym'), lifeBody: () => setLife('body'), lifeHealth: () => setLife('health'),
  lifeAdd: () => { setLife(); const go = () => { const app = lifeApp(); if (app) app.openPicker(); else setTimeout(go, 200); }; go(); },
  lifeSettings: () => { setLife(); const app = lifeApp(); if (app) app.openSettings(); },
  viewCalMonth: () => setView('calMonth'), viewCalAgenda: () => setView('calAgenda'),
  newAppt: () => {
    if (!inCal()) setView(isCalView(settings.lastCal) ? settings.lastCal : 'calMonth');
    const a = newAppt(calDay || today()); sel = {kind: 'appt', id: a.id}; showDetails();
    setTimeout(() => { const f = document.querySelector('#details [data-f="title"]'); if (f) f.focus(); }, 0);
  },
  newTask: () => { setView('tasks'); setTimeout(() => $('#qTitle') && $('#qTitle').focus(), 0); },
  newEvent: () => { setView('events'); setTimeout(() => $('#qTitle') && $('#qTitle').focus(), 0); },
  newSubject: () => { setView('subjects'); setTimeout(() => $('#qTitle') && $('#qTitle').focus(), 0); },
  importPlan: () => importPlan(), exportBackup, exportIcs, print,
  undo, redo, deleteSel,
  viewToday: () => setView('today'), viewWeek: () => setView('week'), viewTasks: () => setView('tasks'), viewEvents: () => setView('events'), viewSubjects: () => setView('subjects'), viewGrades: () => setView('grades'),
  viewLearn: () => { if (settings.view === 'learn' && !drill) settings.learnDeck = ''; setView('learn'); },
  searchCards: () => focusSearch(),
  newDeck: () => { openDeck(''); setTimeout(() => $('#qTitle') && $('#qTitle').focus(), 0); },
  newFolder: () => { const f = ctxFolder != null ? ctxFolder : settings.view === 'learn' && !settings.learnDeck ? settings.learnFolder || '' : ''; ctxFolder = null; if (settings.view !== 'learn' || settings.learnDeck) openDeck(''); newFolder(f); },
  renameFolder: () => { if (ctxFolder) renameFolder(ctxFolder); ctxFolder = null; },
  deleteFolder: () => { if (ctxFolder) deleteFolder(ctxFolder); ctxFolder = null; },
  learnFolder: () => { if (ctxFolder) startDrill({folder: ctxFolder}); ctxFolder = null; },
  newGrade: () => { setView('grades'); setTimeout(() => $('#qSubject') && $('#qSubject').focus(), 0); }, gradeSettings: () => openSettings('grades'),
  togglePanels: () => { settings.dock = !settings.dock; applySettings(); },
  toggleAutoHide: () => { settings.autoHide = !settings.autoHide; applySettings(); },
  settings: () => openSettings(), timetableSettings: () => openSettings('timetable'), calendarSettings: () => openSettings('calendars'),
  refreshCalendars: () => { if (!invoke) return toast(t('cal.appOnly')); refreshCalendars().then(() => toast(t('cal.refreshed'))); },
  langAuto: () => setLang('auto'), langEn: () => setLang('en'), langDe: () => setLang('de'),
  themeDark: () => setTheme('dark'), themeLight: () => setTheme('light'), themeGithub: () => setTheme('github'), themeGithubDark: () => setTheme('github-dark'), themeCli: () => setTheme('cli'), themeCliAmber: () => setTheme('cli-amber'), themeCliCyan: () => setTheme('cli-cyan'), themeCliMagenta: () => setTheme('cli-magenta'), themeCliWhite: () => setTheme('cli-white'), themeMidnight: () => setTheme('midnight'), themeDusk: () => setTheme('dusk'), themeGraphite: () => setTheme('graphite'), themeContrast: () => setTheme('contrast'), themeSand: () => setTheme('sand'), themeRose: () => setTheme('rose'), themeProton: () => setTheme('proton'), themeKnowunity: () => setTheme('knowunity'),
  shortcuts: () => {
    let h = '';
    MENUS.forEach(([m, items]) => {
      const rows = items.filter(it => Array.isArray(it) && it[1]);
      if (rows.length) h += `<h4>${esc(t('menu.' + m))}</h4><table>` + rows.map(it => `<tr><td>${esc(t('a.' + it[0]))}</td><td><kbd>${esc(fmtKey(it[1]))}</kbd></td></tr>`).join('') + '</table>';
    });
    h += `<h4>${esc(t('view.learn'))}</h4><table>${[['learn.k.show', t('learn.space')], ['learn.k.yesno', '1 / 2'], ['learn.k.pick', '1–4'], ['learn.k.next', 'Enter'], ['learn.k.stop', 'Esc']].map(([k, key]) => `<tr><td>${esc(t(k))}</td><td><kbd>${esc(key)}</kbd></td></tr>`).join('')}</table>`;
    h += `<h4>${esc(t('a.viewWeek'))}</h4><table><tr><td>${esc(t('ed.move'))}</td><td><kbd>← ↑ → ↓</kbd></td></tr><tr><td>${esc(t('ui.clearCell'))}</td><td><kbd>${esc(fmtKey('Delete'))}</kbd></td></tr></table>`;
    modal(t('a.shortcuts'), h);
  },
  about: async () => {
    const v = invoke ? await window.__TAURI__.app.getVersion().catch(() => '') : '';
    modal(t('a.about'), `${v ? `<p><b>${esc(t('about.version', {v}))}</b></p>` : ''}<p>${esc(t('about.p1'))}</p><p>${esc(t('about.p2'))}</p>`);
  }
};
// Menu items: [action, shortcut, checked(), fixed]; '-' is a separator, '#key' a section label (as in every Studio app).
const MENUS = [
  ['file', [['importPlan', 'Ctrl+O'], ['exportBackup', 'Ctrl+S'], '-', ['exportIcs', 'Ctrl+E'], ['print', 'Ctrl+P']]],
  ['edit', [['undo', 'Ctrl+Z', null, false, ['Ctrl+Shift+Z']], ['redo', 'Ctrl+Y'], '-', ['deleteSel', 'Delete', null, true]]],
  ['plan', [['newTask', 'Ctrl+N'], ['newEvent', 'Ctrl+Shift+N'], ['newGrade', 'Ctrl+G'], ['newDeck', 'Ctrl+L'], ['newFolder'], ['searchCards', 'Ctrl+F'], ['newSubject'], ['newAppt', 'Ctrl+T'], '-', ['coachAnalyse'], ['agentStudy'], ['aiSettings'], '-', ['gradeSettings'], ['timetableSettings'], ['calendarSettings'], ['refreshCalendars', 'F5']]],
  ['view', [['modeSchool', 'Ctrl+1', () => !inCal() && !inLife()], ['modeCalendar', 'Ctrl+2', () => inCal() && !inLife()], ['modeLife', 'Ctrl+3', () => inLife()], '-', ['viewToday', 'Alt+1', () => settings.view === 'today'], ['viewWeek', 'Alt+2', () => settings.view === 'week'], ['viewTasks', 'Alt+3', () => settings.view === 'tasks'],
    ['viewEvents', 'Alt+4', () => settings.view === 'events'], ['viewSubjects', 'Alt+5', () => settings.view === 'subjects'], ['viewGrades', 'Alt+6', () => settings.view === 'grades'], '-', ['viewStudy', 'Ctrl+Shift+S', () => isLearnView(settings.view)], ['viewLearn', 'Alt+7', () => settings.view === 'learn'], ['viewPlans', 'Ctrl+Shift+P', () => settings.view === 'plans'], ['viewTutor', 'Ctrl+Shift+L', () => settings.view === 'tutor'], ['viewCoach', 'Ctrl+Shift+T', () => settings.view === 'coach'], ['viewFiles', 'Alt+8', () => settings.view === 'files'], '-',
    ['viewCalMonth', 'Alt+9', () => settings.view === 'calMonth'], ['viewCalAgenda', 'Alt+0', () => settings.view === 'calAgenda'], '-',
    ['togglePanels', 'Ctrl+\\', () => settings.dock], ['toggleAutoHide', null, () => settings.autoHide]]],
  ['settings', [['settings', 'Ctrl+,'], '-', '#menu.language',
    ['langAuto', null, () => settings.lang === 'auto'], ['langEn', null, () => settings.lang === 'en'], ['langDe', null, () => settings.lang === 'de'],
    '-', '#menu.theme',
    ['themeDark', null, () => settings.theme === 'dark'], ['themeLight', null, () => settings.theme === 'light'],
    ['themeGithub', null, () => settings.theme === 'github'], ['themeGithubDark', null, () => settings.theme === 'github-dark'], ['themeCli', null, () => settings.theme === 'cli'], ['themeCliAmber', null, () => settings.theme === 'cli-amber'], ['themeCliCyan', null, () => settings.theme === 'cli-cyan'], ['themeCliMagenta', null, () => settings.theme === 'cli-magenta'], ['themeCliWhite', null, () => settings.theme === 'cli-white'], ['themeMidnight', null, () => settings.theme === 'midnight'], ['themeDusk', null, () => settings.theme === 'dusk'], ['themeGraphite', null, () => settings.theme === 'graphite'], ['themeContrast', null, () => settings.theme === 'contrast'], ['themeSand', null, () => settings.theme === 'sand'], ['themeRose', null, () => settings.theme === 'rose'], ['themeProton', null, () => settings.theme === 'proton'], ['themeKnowunity', null, () => settings.theme === 'knowunity']]],
  ['help', [['shortcuts', 'F1'], '-', ['about']]]
];
const allowed = act => !!plan && (act !== 'undo' || hist.back.length > 0) && (act !== 'redo' || hist.fwd.length > 0) && (act !== 'deleteSel' || !!sel);
function run(act) { if (A[act] && allowed(act)) A[act](); }
function syncDisabled() { $$('[data-act]').forEach(b => b.disabled = !allowed(b.dataset.act)); }
const KEYMAP = {};
function buildKeymap() {
  for (const k in KEYMAP) delete KEYMAP[k];
  MENUS.forEach(([, items]) => items.forEach(it => { if (Array.isArray(it) && !it[3]) [it[1], ...(it[4] || [])].forEach(k => { if (k) KEYMAP[k] = it[0]; }); }));
}
let menuOpen = null;
function openMenu(m, items) {
  closeMenus();
  const dd = m.querySelector('.dropdown'); dd.innerHTML = '';
  items.forEach(it => {
    if (it === '-') return dd.append(document.createElement('hr'));
    if (typeof it === 'string') return dd.append(Object.assign(document.createElement('div'), {className: 'dd-label', textContent: t(it.slice(1))}));
    const [act, key, check] = it, b = document.createElement('button');
    b.innerHTML = `<span class="chk">${check && check() ? '&#10003;' : ''}</span><span>${esc(t('a.' + act))}</span><kbd>${esc(key ? fmtKey(key) : '')}</kbd>`;
    b.disabled = !allowed(act);
    b.onmousedown = e => e.preventDefault();
    b.onclick = () => { closeMenus(); run(act); };
    dd.append(b);
  });
  m.classList.add('open'); menuOpen = m;
}
function closeMenus() { $$('.menu.open').forEach(x => x.classList.remove('open')); menuOpen = null; }
function buildMenubar() {
  const nav = $('#menus'); nav.innerHTML = ''; menuOpen = null;
  MENUS.forEach(([name, items]) => {
    const m = document.createElement('div'), b = document.createElement('button'), dd = document.createElement('div');
    m.className = 'menu'; dd.className = 'dropdown'; b.textContent = t('menu.' + name);
    b.onmousedown = e => e.preventDefault();
    b.onclick = () => menuOpen === m ? closeMenus() : openMenu(m, items);
    b.onmouseenter = () => { if (menuOpen && menuOpen !== m) openMenu(m, items); };
    m.append(b, dd); nav.append(m);
  });
}
document.addEventListener('mousedown', e => { if (menuOpen && !e.target.closest('.menu')) closeMenus(); });
const keyOf = act => { for (const [, items] of MENUS) for (const it of items) if (Array.isArray(it) && it[0] === act && it[1]) return it[1]; return ''; };
const tip = act => t('a.' + act) + (keyOf(act) ? ` (${fmtKey(keyOf(act))})` : '');

const SV = p => `<svg viewBox="0 0 24 24">${p}</svg>`;
const ICONS = {
  today: SV('<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4"/><circle cx="12" cy="15" r="2" fill="currentColor"/>'),
  week: SV('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M9 4v16M15 4v16M3 14.5h18"/>'),
  tasks: SV('<path d="m4 7 2 2 4-4M4 17l2 2 4-4M13 7h8M13 17h8"/>'),
  events: SV('<path d="M12 2 3 6v6c0 5 4 9 9 10 5-1 9-5 9-10V6z"/><path d="m9 12 2 2 4-4"/>'),
  subjects: SV('<path d="M4 19V5a2 2 0 0 1 2-2h13v15H6a2 2 0 0 0-2 2zm0 0a2 2 0 0 0 2 2h13"/>'),
  grades: SV('<path d="M4 20h16M7 16V10M12 16V5M17 16v-8"/>'),
  calMonth: SV('<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4M7.5 13h.01M12 13h.01M16.5 13h.01M7.5 17h.01M12 17h.01"/>'),
  calAgenda: SV('<path d="M8 6h13M8 12h13M8 18h13"/><rect x="2.5" y="4.5" width="3" height="3" rx=".5"/><rect x="2.5" y="10.5" width="3" height="3" rx=".5"/><rect x="2.5" y="16.5" width="3" height="3" rx=".5"/>'),
  school: SV('<path d="m2 9 10-5 10 5-10 5z"/><path d="M6 11v5c3 2.5 9 2.5 12 0v-5M22 9v6"/>'),
  lifeTab: SV('<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>'),
  lifeToday: SV('<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 8 8"/><path d="M12 8v4l3 2"/>'),
  lifeFood: SV('<path d="M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10M17 3c-2 1-3 4-3 7h3v11"/>'),
  lifeGym: SV('<path d="M6 8v8M18 8v8M3 10v4M21 10v4M6 12h12"/>'),
  lifeBody: SV('<circle cx="12" cy="5" r="2.5"/><path d="M5 9h14M12 9v6M12 15l-3 6M12 15l3 6"/>'),
  lifeHealth: SV('<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/><path d="M5 12h3l2-3 2 5 2-2h5"/>'),
  tutor: SV('<path d="M4 5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-6l-4 4v-4H6a2 2 0 0 1-2-2z"/><path d="M9.5 8a2.5 2.5 0 1 1 3.3 2.4c-.5.2-.8.6-.8 1.1v.3M12 13.5v.01"/>'),
  coach: SV('<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1M8.5 11l2 2 4-4M8.5 17h7"/>'),
  files: SV('<path d="M3 6.5a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'),
  study: SV('<path d="M2 8.5 12 4l10 4.5-10 4.5z"/><path d="M6 10.5v5c3 2.5 9 2.5 12 0v-5"/><path d="M12 13v7"/>'),
  plans: SV('<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4M7.5 13.5l1.5 1.5 3-3M14 14h3M7.5 18h9"/>'),
  learn: SV('<rect x="2.5" y="7" width="14" height="13" rx="2"/><path d="M7.5 7V5.5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-3"/><path d="M6 13.5h7"/>'),
  open: SV('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'),
  save: SV('<path d="M5 3h11l5 5v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M7 3v5h8M7 21v-7h10v7"/>'),
  undo: SV('<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>'),
  redo: SV('<path d="m15 14 5-5-5-5"/><path d="M20 9H9a5 5 0 0 0 0 10h3"/>'),
  ics: SV('<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4M12 12v6M9 15l3 3 3-3"/>'),
  print: SV('<path d="M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="7"/>'),
  panel: SV('<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M15 3v18"/>'),
  help: SV('<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5v.01"/>'),
  gear: SV('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>')
};
function makeBtn(act, html, cls = '') {
  const b = document.createElement('button');
  b.className = 'ibtn' + (cls ? ' ' + cls : ''); b.innerHTML = html; b.title = tip(act); b.dataset.act = act;
  return b;
}
/* ================= Life mode ================= */
/* The third tab „Leben“: nutrition, training and body (formerly the app Life Studio). It lives in ui/life/ and runs in a
   frame that is made once and then kept (a running workout, the rest timer, the fasting clock go on while another tab
   is shown). Plan Studio gives it the title bar, the tool rail and the status bar; the frame tells which of its views is
   shown (lifeChanged) and how saving goes (lifeStatus). Its data is its own file (src-tauri/src/life.rs). */
const LIFE_VIEWS = [['today', 'lifeToday', 'lifeToday'], ['food', 'lifeFood', 'lifeFood'], ['gym', 'lifeGym', 'lifeGym'], ['body', 'lifeBody', 'lifeBody'], ['health', 'lifeHealth', 'lifeHealth']];
const inLife = () => !!settings.life;
let lifeFrame = null, lifeView = '', lifeSt = null;
const lifeApp = () => lifeFrame && lifeFrame.contentWindow && lifeFrame.contentWindow.__lf;
function applyLife() {
  document.body.classList.toggle('life', inLife());
  if (inLife() && !lifeFrame) {
    lifeFrame = document.createElement('iframe');
    lifeFrame.id = 'lifeFrame'; lifeFrame.src = 'life/index.html'; lifeFrame.title = t('mode.life');
    $('.center').append(lifeFrame);
  }
  if (inLife() && lifeFrame) setTimeout(() => { try { lifeFrame.contentWindow.focus(); } catch (e) {} }, 0);
  buildRail(); updateStatus();
}
function setLife(v) {
  if (!settings.life) { settings.life = true; saveSettings(); applyLife(); }
  const app = lifeApp();
  if (v && app) app.setView(v);
}
window.lifeChanged = v => { lifeView = v; if (inLife()) buildRail(true); };
window.lifeStatus = st => { lifeSt = st; if (inLife()) updateStatus(); };
window.lifeKey = combo => run({'Ctrl+1': 'modeSchool', 'Ctrl+2': 'modeCalendar', 'Ctrl+3': 'modeLife'}[combo]);

/* The tool rail and the tabs Schule | Kalender | Leben: each tab has its own views. */
let railMode = null;
function buildRail(force = false) {
  const mode = inLife() ? 'life' : inCal() ? 'calendar' : 'school';
  if (!force && mode === railMode) return;
  railMode = mode;
  const tools = $('#tools'); tools.innerHTML = '';
  (mode === 'life' ? LIFE_VIEWS.map(([, a, i]) => [a, i]) : mode === 'calendar' ? [['viewCalMonth', 'calMonth'], ['viewCalAgenda', 'calAgenda']]
    : [['viewToday', 'today'], ['viewWeek', 'week'], ['viewTasks', 'tasks'], ['viewEvents', 'events'], ['viewGrades', 'grades'], ['viewStudy', 'study'], ['viewSubjects', 'subjects']])
    .forEach(([a, i]) => tools.append(makeBtn(a, ICONS[i], 'view')));
  if (mode === 'calendar') tools.append(makeBtn('calendarSettings', ICONS.gear));
  if (mode === 'life') {
    tools.append(makeBtn('lifeSettings', ICONS.gear));
    LIFE_VIEWS.forEach(([v, a]) => { const b = tools.querySelector(`[data-act="${a}"]`); if (b) b.classList.toggle('active', v === lifeView); });
  }
  $('#modeTabs').innerHTML = [['school', 'modeSchool', 'school'], ['calendar', 'modeCalendar', 'calMonth'], ['life', 'modeLife', 'lifeTab']].map(([m, act, icon]) =>
    `<div class="tab${m === mode ? ' active' : ''}" data-act="${act}" title="${esc(tip(act))}">${ICONS[icon]}<span class="name">${esc(t('mode.' + m))}</span></div>`).join('');
  const cta = $('.menubar .cta');
  const [ca, ci] = mode === 'life' ? ['lifeAdd', 'ui.ctaFood'] : mode === 'calendar' ? ['newAppt', 'ui.ctaAppt'] : ['newTask', 'ui.ctaTask'];
  cta.dataset.act = ca; cta.dataset.i18n = ci; cta.textContent = t(ci);
  syncDisabled();
}
function buildToolbars() {
  const fill = (id, list) => { const box = $(id); box.innerHTML = ''; list.forEach(([a, i]) => box.append(makeBtn(a, i))); };
  fill('#fileBtns', [['importPlan', ICONS.open], ['exportBackup', ICONS.save], ['undo', ICONS.undo], ['redo', ICONS.redo]]);
  fill('#viewBtns', [['exportIcs', ICONS.ics], ['print', ICONS.print], ['togglePanels', ICONS.panel], ['settings', ICONS.gear], ['shortcuts', ICONS.help]]);
  buildRail(true);
  $('#ctxBar').innerHTML = '';
  $$('[data-act="togglePanels"]').forEach(b => b.classList.toggle('active', settings.dock));
  syncDisabled();
}
document.addEventListener('mousedown', e => { if (e.target.closest('.ibtn,.cta')) e.preventDefault(); });
document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b && !b.disabled) run(b.dataset.act); });

/* ================= Modal, settings ================= */
let settingsOpen = false, prefsSection = 'general', ctxFolder = null;
function modal(title, html) {
  $('.modal').classList.remove('wide'); $('#modalFoot').hidden = true; settingsOpen = false;
  $('#modalTitle').textContent = title; $('#modalBody').innerHTML = html; $('#modal').classList.add('show');
}
function closeModal() { $('#modal').classList.remove('show'); settingsOpen = false; }
$('#modalClose').onclick = closeModal;
$('#modal').onmousedown = e => { if (e.target.id === 'modal') closeModal(); };
function openSettings(section) {
  if (section) prefsSection = section;
  if (prefsSection === 'ai') AI.check();
  $('.modal').classList.add('wide'); $('#modalFoot').hidden = false;
  settingsOpen = true; renderSettings(); $('#modal').classList.add('show');
}
function renderSettings() {
  const opt = (v, label, c) => `<option value="${v}"${String(v) === String(c) ? ' selected' : ''}>${esc(label)}</option>`;
  const sw = (name, label) => `<label class="switch"><input type="checkbox" data-sw="${name}"${settings[name] ? ' checked' : ''}><span></span>${esc(label)}</label>`;
  const mock = th => `<div class="tc-mock" data-theme="${th}"><div class="tc-bar"><i></i><i></i><i></i><b></b></div>
    <div class="tc-body" style="grid-template-columns:14px 1fr 38px"><div class="tc-rail"></div>
    <div class="tc-pv" style="padding:10px 12px"><div class="tc-paper" style="border-radius:3px;border-bottom:var(--paper-border)"><i></i><i style="width:70%"></i><i style="width:50%"></i></div></div><div class="tc-dock"></div></div></div>`;
  const body = {
    general: `<h3>${esc(t('set.language'))}</h3><p class="hint">${esc(t('set.languageHint'))}</p>
      <select class="wide-sel" data-sel="lang">${opt('auto', t('a.langAuto'), settings.lang)}${opt('en', 'English', settings.lang)}${opt('de', 'Deutsch', settings.lang)}</select>
      <h3>${esc(t('set.layout'))}</h3>${sw('dock', t('set.panels'))}${sw('autoHide', t('set.autoHide'))}
      ${invoke ? `<h3>${esc(t('sync.where'))}</h3><p class="hint">${esc(t('sync.place.' + planFile.place, {p: planFile.folder}))}</p>` : ''}`,
    mycal: `<h3>${esc(t('mycal.what'))}</h3><p class="hint">${esc(t('mycal.whatHint'))}</p>${sw('icsTasks', t('set.icsTasks'))}
      <p class="hint">${esc(t('set.icsWeeksHint'))}</p><select class="wide-sel" data-sel="icsWeeks">${[0, 2, 4, 8, 12, 20].map(n => opt(n, n ? t('set.icsWeeksN', {n}) : t('set.icsWeeks0'), settings.icsWeeks || 0)).join('')}</select>
      <h3>${esc(t('mycal.icloud'))}</h3><p class="hint">${esc(t('mycal.icloudHint'))}</p>
      ${!invoke ? `<p class="hint">${esc(t('mycal.appOnly'))}</p>` : icloud.connected
        ? `<p>${esc(t('mycal.connectedAs', {user: icloud.user}))}<br><span class="meta">${esc(icloudBusy ? t('mycal.syncing') : icloud.last_sync ? t('mycal.lastSync', {when: new Date(icloud.last_sync).toLocaleString(effectiveLang() === 'de' ? 'de-DE' : 'en-GB', {dateStyle: 'short', timeStyle: 'short'})}) : '')}</span>
          ${icloudErr ? `<br><span style="color:var(--danger)">${esc(icloudErr)}</span>` : ''}</p>
          <p><button class="btn-sm primary" data-mycal="sync"${icloudBusy ? ' disabled' : ''}>${esc(t('mycal.syncNow'))}</button> <button class="btn-sm" data-mycal="disconnect">${esc(t('mycal.disconnect'))}</button></p>`
        : `<div class="ed-field" style="max-width:420px"><label>${esc(t('mycal.appleId'))}</label><input class="field-in" id="icUser" type="email" autocomplete="username" placeholder="name@icloud.com"></div>
          <div class="ed-field" style="max-width:420px"><label>${esc(t('mycal.appPass'))}</label><input class="field-in" id="icPass" type="password" autocomplete="off" placeholder="xxxx-xxxx-xxxx-xxxx"></div>
          ${icloudErr ? `<p class="hint" style="color:var(--danger)">${esc(icloudErr)}</p>` : ''}
          <p><button class="btn-sm primary" data-mycal="connect">${esc(t('mycal.connect'))}</button> <button class="btn-sm" data-mycal="appleid">${esc(t('mycal.makePass'))}</button></p>
          <p class="hint">${esc(t('mycal.passHint'))}</p>`}
      <h3>${esc(t('mycal.feed'))}</h3><p class="hint">${esc(t('mycal.feedHint'))}</p>
      ${!invoke ? `<p class="hint">${esc(t('mycal.appOnly'))}</p>` : `${sw('feedOn', t('mycal.feedOn'))}
      ${settings.feedOn && feedUrl ? `<div class="ed-field"><input class="field-in" readonly value="${esc(feedUrl)}" style="width:100%;max-width:560px"></div>
        <p><button class="btn-sm primary" data-mycal="open">${esc(t('mycal.openApp'))}</button> <button class="btn-sm" data-mycal="copy">${esc(t('mycal.copy'))}</button></p>
        <p class="hint">${esc(t('mycal.feedHow'))}</p>` : ''}`}`,
    appearance: (window.Shared ? Shared.scopePicker() : '') + `<h3>${esc(t('set.theme'))}</h3><div class="theme-grid">` + THEMES.map(th =>
      `<button class="theme-card${settings.theme === th ? ' active' : ''}" data-theme-pick="${th}">${mock(th)}
       <div class="theme-name">${esc(t('theme.' + th))}<span>${settings.theme === th ? '&#10003;' : ''}</span></div></button>`).join('') + '</div>' + (window.Shared ? Shared.layoutHeading() : ''),
    timetable: `<h3>${esc(t('set.days'))}</h3><select class="wide-sel" data-plan="days">${opt(5, t('set.days5'), plan.days)}${opt(6, t('set.days6'), plan.days)}</select>
      <h3>${esc(t('set.periods'))}</h3><p class="hint">${esc(t('set.periodsHint'))}</p>
      <div class="ed-field" style="max-width:360px"><label>${esc(t('set.periodName'))}</label><input class="field-in" data-plan-text="periodName" value="${esc(plan.periodName || '')}" placeholder="${esc(t('ui.period'))}"></div>
      <div class="periods">${plan.periods.map((p, i) => `<b>${i + 1}.</b><input type="time" data-pstart="${i}" value="${esc(p.start)}"><input type="time" data-pend="${i}" value="${esc(p.end)}">`).join('')}</div>
      <p><button class="btn-sm" data-period="add">${esc(t('set.addPeriod'))}</button> <button class="btn-sm" data-period="remove"${plan.periods.length <= 1 ? ' disabled' : ''}>${esc(t('set.removePeriod'))}</button></p>
      <h3>${esc(t('set.blocked'))}</h3><p class="hint">${esc(t('set.blockedHint'))}</p>
      <table class="block-grid"><tr><th></th>${Array.from({length: plan.days}, (_, d) => `<th>${esc(dayName(d, 'short'))}</th>`).join('')}</tr>
        ${plan.periods.map((p, i) => `<tr><td>${i + 1}.</td>${Array.from({length: plan.days}, (_, d) => `<td><button data-block="${d}|${i}" class="${blockedAt(d, i) ? 'on' : ''}" title="${esc(dayName(d))} ${i + 1}."></button></td>`).join('')}</tr>`).join('')}</table>
`,
    year: (() => {
      const rows = (kind, list) => list.map(x => `<div class="term-row"><input class="field-in" data-range="${kind}|${x.id}|name" value="${esc(x.name)}"><input type="date" data-range="${kind}|${x.id}|from" value="${esc(x.from)}"><span>–</span><input type="date" data-range="${kind}|${x.id}|to" value="${esc(x.to)}"><button class="btn-sm danger-btn" data-range-del="${kind}|${x.id}">${esc(t('cal.remove'))}</button></div>`).join('');
      const c = plan.weekCycle || {};
      return `<h3>${esc(t('set.terms'))}</h3><p class="hint">${esc(t('set.termsHint'))}</p>${rows('terms', terms())}
        <p><button class="btn-sm" data-range-add="terms">${esc(t('set.addTerm'))}</button></p>
        <h3>${esc(t('set.holidays'))}</h3><p class="hint">${esc(t('set.holidaysHint'))}</p>${rows('holidays', holidays())}
        <p><button class="btn-sm" data-range-add="holidays">${esc(t('set.addHoliday'))}</button></p>
        <h3>${esc(t('set.weekTypes'))}</h3><p class="hint">${esc(t('set.weekTypesHint'))}</p>
        <div class="daylen"><label>${esc(t('set.weekMode'))}</label><select data-cycle="mode">${opt('pattern', t('set.weekMode.pattern'), byHolidays(c) ? 'holidays' : 'pattern')}${opt('holidays', t('set.weekMode.holidays'), byHolidays(c) ? 'holidays' : 'pattern')}</select></div>
        ${byHolidays(c) ? `<p class="hint">${esc(t('set.weekHolidaysHint'))}</p>
          <div class="daylen"><label>${esc(t('set.hBefore'))}</label><input class="field-in" data-cycle="hBefore" value="${esc(c.hBefore || '')}" placeholder="A">
          <label>${esc(t('set.hAfter'))}</label><input class="field-in" data-cycle="hAfter" value="${esc(c.hAfter || '')}" placeholder="A">
          <label>${esc(t('set.hOther'))}</label><input class="field-in" data-cycle="hOther" value="${esc(c.hOther || '')}" placeholder="B"></div>
          ${holidays().length ? '' : `<p class="hint" style="color:var(--warn)">${esc(t('set.needHolidays'))}</p>`}` : `
        <div class="daylen"><label>${esc(t('set.weekNames'))}</label><input class="field-in" data-cycle="names" value="${esc((c.names || []).join(', '))}" placeholder="A, B">
        ${cycle() ? (() => { const L = c.names.length, rep2 = L !== new Set(c.names).size;
          // The place of this week in the pattern (with repeated names the place matters, e.g. the first or second A).
          const m0 = mondayOf(today()), a = mondayOf(c.anchor);
          let n = 0; if (m0 >= a) { for (let w = a; w < m0; w = addDays(w, 7)) if (!(c.skipHolidays && holidayWeek(w))) n++; } else { for (let w = m0; w < a; w = addDays(w, 7)) if (!(c.skipHolidays && holidayWeek(w))) n--; }
          const cur = (((c.start || 0) + n) % L + L) % L;
          return `<label>${esc(t('set.thisWeekIs'))}</label><select data-cycle="now">${c.names.map((nm, k) => `<option value="${k}"${k === cur ? ' selected' : ''}>${esc(rep2 ? t('set.patternPlace', {k: k + 1, name: nm}) : t('tt.weekType', {name: nm}))}</option>`).join('')}</select>`; })() : ''}</div>
        ${cycle() ? `<label class="switch"><input type="checkbox" data-cycle="skip"${c.skipHolidays ? ' checked' : ''}><span></span>${esc(t('set.skipHolidayWeeks'))}</label>` : ''}`}
        ${cycle() && Object.keys(c.overrides || {}).length ? `<p class="hint">${esc(t('set.overrides', {list: Object.entries(c.overrides).sort().map(([m, nm]) => `${fmtDate(m, {day: 'numeric', month: 'numeric'})}: ${nm}`).join(', ')}))}
          <button class="btn-sm" data-cycle-clear>${esc(t('set.clearOverrides'))}</button></p>` : ''}`;
    })(),
    study: (() => {
      const c = studyCfg(), num = (k, v, min, max, step = 5) => `<input class="field-in" type="number" min="${min}" max="${max}" step="${step}" data-study="${k}" value="${esc(v)}" style="width:80px">`;
      return `<h3>${esc(t('study.set'))}</h3><p class="hint">${esc(t('study.setHint'))}</p>
        <div class="daylen"><label>${esc(t('study.perDay'))}</label><span>${num('perDay', c.perDay, 15, 600, 15)} ${esc(t('study.minutes'))}</span>
          <label>${esc(t('study.chunk'))}</label><span>${num('chunk', c.chunk, 10, 180)} ${esc(t('study.minutes'))}</span>
          <label>${esc(t('study.from'))}</label><input type="time" data-study="from" value="${esc(c.from)}">
          ${STUDY_TYPES.map(ty => `<label>${esc(t('type.' + ty))}</label><span>${num('lead.' + ty, c.lead[ty], 1, 60, 1)} ${esc(t('study.daysBefore'))} · ${num('total.' + ty, c.total[ty], 15, 3000, 15)} ${esc(t('study.minutes'))}</span>`).join('')}</div>
        <h3>${esc(t('study.timer'))}</h3><div class="daylen"><label>${esc(t('study.work'))}</label><span>${num('work', c.work, 5, 120)} ${esc(t('study.minutes'))}</span>
          <label>${esc(t('study.rest'))}</label><span>${num('rest', c.rest, 1, 60, 1)} ${esc(t('study.minutes'))}</span></div>
        <label class="switch"><input type="checkbox" data-study="inCalendar"${c.inCalendar ? ' checked' : ''}><span></span>${esc(t('study.inCalendar'))}</label>
        <h3>${esc(t('remind.set'))}</h3><p class="hint">${esc(t('remind.setHint'))}</p>
        <label class="switch"><input type="checkbox" data-study="remind"${c.remind ? ' checked' : ''}><span></span>${esc(t('remind.on'))}</label>
        ${c.remind ? `<div class="daylen"><label>${esc(t('remind.at'))}</label><input type="time" data-study="remindAt" value="${esc(c.remindAt)}">
          <label>${esc(t('remind.exam'))}</label><select data-study="remindExam">${[0, 1, 2, 3, 5, 7].map(n => opt(n, n ? t('remind.examN', {n}) : t('remind.exam0'), c.remindExam)).join('')}</select></div>
          <p><button class="btn-sm" data-remind-test>${esc(t('remind.test'))}</button></p>` : ''}
        <p class="hint">${esc(t('remind.appHint'))}</p>`;
    })(),
    grades: (() => {
      const cfg = gradeCfg(), sum = cfg.cats.reduce((n, c) => n + (+c.weight || 0), 0);
      return `<h3>${esc(t('grade.scale'))}</h3><select class="wide-sel" data-gcfg="scale">${['g16', 'p15', 'pct'].map(k => opt(k, t('grade.scale.' + k), cfg.scale)).join('')}</select>
        ${cfg.scale === 'g16' ? `<h3>${esc(t('grade.plus'))}</h3><p class="hint">${esc(t('grade.plusHint'))}</p><select class="wide-sel" data-gcfg="plus">${opt(0, t('grade.plusOff'), cfg.plus)}${[0.25, 0.3, 0.33, 0.5].map(v => opt(v, t('grade.plusOpt', {v: lang === 'de' ? String(v).replace('.', ',') : v}), cfg.plus)).join('')}</select>` : ''}
        <h3>${esc(t('grade.cats'))}</h3><p class="hint">${esc(t('grade.catsHint'))}</p>
        ${cfg.cats.map(c => `<div class="term-row"><input class="field-in" data-gcat="${esc(c.id)}|name" value="${esc(c.name)}"><input class="field-in" style="width:64px" data-gcat="${esc(c.id)}|weight" value="${esc(c.weight)}"><span>%</span>${cfg.cats.length > 1 ? `<button class="btn-sm danger-btn" data-gcat-del="${esc(c.id)}">${esc(t('cal.remove'))}</button>` : ''}</div>`).join('')}
        ${sum !== 100 ? `<p class="hint">${esc(t('grade.sumHint', {n: sum}))}</p>` : ''}
        <p><button class="btn-sm" data-gcat-add>${esc(t('grade.addCat'))}</button></p>`;
    })(),
    electives: (() => {
      const gs = groups();
      const areaBox = g => { const a = areaOf(g), cats = categoriesOf(g);
        return `<div class="lesson-box"><div class="lb-h">${openSlot(g)}<span class="meta">${esc(t('area.count', {n: plan.subjects.filter(s => (s.group || '').trim() === g).length}))}</span></div>
          <label class="switch"><input type="checkbox" data-area="${esc(g)}|weekly"${weeklyArea(g) ? ' checked' : ''}><span></span>${esc(t('area.weekly'))}</label>
          <label class="switch"><input type="checkbox" data-area="${esc(g)}|optional"${optionalArea(g) ? ' checked' : ''}><span></span>${esc(t('area.optional'))}</label>
          <div class="daylen"><label>${esc(t('area.deadline'))}</label><input type="time" data-area="${esc(g)}|deadline" value="${esc(a.deadline || '')}">
          <label>${esc(t('area.rule'))}</label><div class="rule"><input type="number" min="0" max="20" data-area="${esc(g)}|min" value="${esc(a.min || '')}" placeholder="0">
            <span>× ${esc(t('area.from'))}</span><input class="field-in" data-area="${esc(g)}|category" list="cat-${esc(g)}" value="${esc(a.category || '')}" placeholder="${esc(t('area.categoryPh'))}"><datalist id="cat-${esc(g)}">${cats.map(k => `<option value="${esc(k)}">`).join('')}</datalist>
            ${cycle() ? `<select data-area="${esc(g)}|ruleWeek"><option value="">${esc(t('tt.everyWeek'))}</option>${weekNames().map(n => `<option value="${esc(n)}"${a.ruleWeek === n ? ' selected' : ''}>${esc(t('tt.weekType', {name: n}))}</option>`).join('')}</select>` : ''}</div></div></div>`; };
      return `<h3>${esc(t('set.electives'))}</h3><p class="hint">${esc(t('area.intro'))}</p>
        ${gs.length ? gs.map(areaBox).join('') : `<p class="hint">${esc(t('area.none'))}</p>`}`;
    })(),
    calendars: (() => {
      const list = calendars().map(c => {
        const cache = (plan.calCache || {})[c.id] || {};
        const state = cache.error ? `<span style="color:var(--danger)">${esc(t('cal.error', {e: cache.error}))}</span>`
          : cache.at ? esc(t('cal.updated', {n: (cache.events || []).length, when: new Date(cache.at).toLocaleString(effectiveLang() === 'de' ? 'de-DE' : 'en-GB', {dateStyle: 'short', timeStyle: 'short'})})) : esc(t('cal.notYet'));
        return `<div class="row" style="align-items:flex-start"><span class="colors">${CAL_COLORS.map(col => `<button data-cal-color="${c.id}|${col}" class="${col === c.color ? 'on' : ''}" style="background:${col};width:16px;height:16px"></button>`).join('')}</span>
          <span class="grow" style="white-space:normal"><b>${esc(c.name || t('cal.unnamed'))}</b><br><span class="meta">${state}</span></span>
          <label class="switch" style="margin:0"><input type="checkbox" data-cal-on="${c.id}"${c.off ? '' : ' checked'}><span></span></label>
          <button class="btn-sm danger-btn" data-cal-del="${c.id}">${esc(t('cal.remove'))}</button></div>`;
      }).join('');
      return `<h3>${esc(t('set.calendars'))}</h3><p class="hint">${esc(t('cal.hint'))}</p>${list || `<p class="hint">${esc(t('cal.none'))}</p>`}
        <h3>${esc(t('cal.add'))}</h3>
        <div class="ed-field"><input class="field-in" id="calUrl" placeholder="${esc(t('cal.urlPh'))}" style="width:100%;max-width:520px"></div>
        <div class="ed-field"><input class="field-in" id="calName" placeholder="${esc(t('cal.namePh'))}" style="width:100%;max-width:520px"></div>
        <p><button class="btn-sm primary" data-cal-add>${esc(t('cal.add'))}</button> ${calendars().length ? `<button class="btn-sm" data-act="refreshCalendars">${esc(t('a.refreshCalendars'))}</button>` : ''}</p>
        <h3>${esc(t('cal.howTitle'))}</h3><p class="hint"><b>Google:</b> ${esc(t('cal.howGoogle'))}</p><p class="hint"><b>Apple / iCloud:</b> ${esc(t('cal.howApple'))}</p>
        <p class="hint"><b>Outlook:</b> ${esc(t('cal.howOutlook'))}</p><p class="hint">${esc(t('cal.secret'))}</p>`;
    })(),
    ai: AI.settingsHtml(),
    keys: '<div id="keysBox"></div>'
  };
  const sections = ['general', 'appearance', 'timetable', 'year', 'electives', 'grades', 'study', 'calendars', 'mycal', 'ai', 'keys'];
  $('#modalTitle').textContent = t('set.title');
  $('#modalBody').innerHTML = `<div class="prefs"><nav>${sections.map(k =>
    `<button data-sec="${k}" class="${k === prefsSection ? 'active' : ''}">${esc(t('set.' + k))}</button>`).join('')}</nav><section>${body[prefsSection]}</section></div>`;
  if (prefsSection === 'keys') Shortcuts.editor($('#keysBox'), {MENUS, keys: settings.keys || {}, t, fmtKey, comboOf, label: a => t('a.' + a),
    onChange: keys => { settings.keys = keys; applySettings(); }});
  $('#modalFoot').innerHTML = `<button class="btn-sm" data-pref="reset">${esc(t('set.reset'))}</button><span class="flex"></span>
    <button class="btn-sm primary" data-pref="done">${esc(t('set.done'))}</button>`;
}
$('#modal').addEventListener('click', e => {
  if (!settingsOpen) return;
  if (e.target.closest('[data-remind-test]')) {
    const r = remindInfo(), m = r.n || r.exams.length ? remindText(r) : {title: t('remind.testTitle'), body: t('remind.testBody')};
    notify(m.title, m.body); return;
  }
  const bl = e.target.closest('[data-block]');
  if (bl) {
    const k = bl.dataset.block;
    change(() => {
      // Short days set before become single blocked slots, so every slot can be changed on its own.
      const set = new Set(plan.blocked || []);
      for (let d = 0; d < plan.days; d++) for (let i = periodsOn(d); i < plan.periods.length; i++) set.add(`${d}|${i}`);
      plan.dayPeriods = [];
      set.has(k) ? set.delete(k) : set.add(k);
      plan.blocked = [...set].sort();
    });
    renderSettings(); return;
  }
  if (e.target.closest('[data-gcat-add]')) {
    change(() => { const c = gradeCfg(); plan.gradeCfg = {...(plan.gradeCfg || {}), cats: [...c.cats, {id: uid(), name: t('grade.newCat'), weight: 0}]}; });
    renderSettings(); return;
  }
  const gd = e.target.closest('[data-gcat-del]');
  if (gd) {
    const id = gd.dataset.gcatDel, c = gradeCfg();
    if (grades().some(g => catOf(g, c).id === id) && !confirm(t('grade.delCatAsk'))) return;
    change(() => { plan.gradeCfg = {...(plan.gradeCfg || {}), cats: c.cats.filter(x => x.id !== id)}; });
    renderSettings(); return;
  }
  if (e.target.closest('[data-cycle-clear]')) { change(() => { plan.weekCycle.overrides = {}; }); renderSettings(); return; }
  const ra = e.target.closest('[data-range-add]');
  if (ra) {
    const kind = ra.dataset.rangeAdd, list = plan[kind] || [], last = list[list.length - 1];
    const from = last && validIso(last.to) ? addDays(last.to, 1) : today();
    change(() => { plan[kind] = [...list, {id: uid(), name: t(kind === 'terms' ? 'set.termN' : 'set.holidayN', {n: list.length + 1}), from, to: addDays(from, kind === 'terms' ? 69 : 13)}]; });
    renderSettings(); return;
  }
  const rd = e.target.closest('[data-range-del]');
  if (rd) {
    const [kind, id] = rd.dataset.rangeDel.split('|');
    change(() => { plan[kind] = (plan[kind] || []).filter(x => x.id !== id); if (kind === 'terms') plan.lessons.forEach(l => { if (l.terms) l.terms = l.terms.filter(y => y !== id); }); });
    renderSettings(); return;
  }
  const mc = e.target.closest('[data-mycal]');
  if (mc) return myCalClick(mc);
  const cal = e.target.closest('[data-cal-add],[data-cal-del],[data-cal-color]');
  if (cal) return calendarClick(cal);
  const x = e.target.closest('[data-sec],[data-theme-pick],[data-pref],[data-period]'); if (!x) return;
  if (x.dataset.sec) prefsSection = x.dataset.sec;
  else if (x.dataset.themePick) settings.theme = x.dataset.themePick;
  else if (x.dataset.period === 'add') {
    const last = plan.periods[plan.periods.length - 1], s = minutesOf(last.end) + 5, f = m => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;
    change(() => plan.periods.push({start: f(s), end: f(s + 45)}));
  } else if (x.dataset.period === 'remove') {
    const n = plan.periods.length - 1;
    change(() => { plan.periods.pop(); plan.lessons = plan.lessons.filter(l => l.period < n); });
  }
  else if (x.dataset.pref === 'done') return closeModal();
  else if (x.dataset.pref === 'reset') { settings = {...DEF, view: settings.view}; toast(t('set.resetDone')); }
  applySettings(); renderSettings();
});
$('#modal').addEventListener('change', e => {
  const d = e.target.dataset;
  if (d.sel) { settings[d.sel] = d.sel === 'icsWeeks' ? +e.target.value : e.target.value; applySettings(); renderSettings(); if (d.sel === 'icsWeeks') pushCalendars(true); }
  if (d.sw) {
    settings[d.sw] = e.target.checked; applySettings();
    if (d.sw === 'feedOn') { if (settings.feedOn) startFeed(); else renderSettings(); }
    if (d.sw === 'icsTasks') pushCalendars(true);
  }
  if (d.calOn) { const c = calendars().find(x => x.id === d.calOn); change(() => { c.off = !e.target.checked; }); renderSettings(); return; }
  if (d.range) {
    const [kind, id, k] = d.range.split('|'), x = (plan[kind] || []).find(y => y.id === id), v = e.target.value.trim();
    if (x && (k === 'name' ? v : validIso(v))) change(() => { x[k] = v; if (x.from > x.to) x[k === 'from' ? 'to' : 'from'] = v; });
    renderSettings(); return;
  }
  if (d.study) {
    const [k, sub] = d.study.split('.'), v = e.target.type === 'checkbox' ? e.target.checked : k === 'from' || k === 'remindAt' ? e.target.value : k === 'remindExam' ? Math.max(0, +e.target.value || 0) : Math.max(1, Math.round(+e.target.value) || 1);
    if (k === 'remindAt' && !/^\d\d:\d\d$/.test(v)) return;
    change(() => { const c = {...studyCfg()}; if (sub) c[k] = {...c[k], [sub]: v}; else c[k] = v; plan.studyCfg = c; });
    if (k === 'inCalendar') pushCalendars(true);
    if (k === 'remind' || k === 'remindAt') { settings.remindedOn = ''; settings.remindSnooze = 0; saveSettings(); if (k === 'remind') renderSettings(); }
    return;
  }
  if (d.gcfg) {
    const v = d.gcfg === 'plus' ? +e.target.value : e.target.value;
    change(() => { plan.gradeCfg = {...(plan.gradeCfg || {}), [d.gcfg]: v}; });
    renderSettings(); return;
  }
  if (d.gcat) {
    const [id, k] = d.gcat.split('|'), v = e.target.value.trim().replace(',', '.');
    change(() => {
      const c = gradeCfg();
      plan.gradeCfg = {...(plan.gradeCfg || {}), cats: c.cats.map(x => x.id !== id ? x : {...x, [k]: k === 'weight' ? Math.max(0, +v || 0) : v || x.name})};
    });
    renderSettings(); return;
  }
  if (d.planText) { change(() => { plan[d.planText] = e.target.value.trim(); }); return; }
  if (d.cycle) {
    const v = e.target.type === 'checkbox' ? e.target.checked : e.target.value.trim();
    change(() => {
      const c = plan.weekCycle = plan.weekCycle || {};
      if (d.cycle === 'mode') {
        c.mode = v;
        if (v === 'holidays' && !c.hOther) { const n = [...new Set(c.names || [])]; c.hBefore = c.hAfter = n[0] || 'A'; c.hOther = n[1] || 'B'; }
      } else if (['hBefore', 'hAfter', 'hOther'].includes(d.cycle)) c[d.cycle] = v.slice(0, 12);
      else if (d.cycle === 'names') {
        c.names = v.split(/[,;/\s]+/).map(x => x.trim()).filter(Boolean).slice(0, 12);
        if ((c.start || 0) >= c.names.length) c.start = 0;
        if (!validIso(c.anchor)) { c.anchor = mondayOf(today()); c.start = 0; }
      } else if (d.cycle === 'skip') c.skipHolidays = v;
      else if (d.cycle === 'now') { c.anchor = mondayOf(today()); c.start = Math.max(0, +v || 0); if (c.overrides) delete c.overrides[mondayOf(today())]; }
      else if (d.cycle === 'clearOverrides') c.overrides = {};
    });
    renderSettings(); return;
  }
  if (d.area) {
    const i = d.area.lastIndexOf('|'), g = d.area.slice(0, i), k = d.area.slice(i + 1);
    const v = e.target.type === 'checkbox' ? e.target.checked : k === 'min' ? Math.max(0, Math.round(+e.target.value) || 0) : e.target.value.trim();
    change(() => { plan.areas = {...(plan.areas || {}), [g]: {...areaOf(g), [k]: v}}; });
    return;
  }
  if (d.plan === 'days') { const n = +e.target.value; change(() => { plan.days = n; plan.lessons = plan.lessons.filter(l => l.day < n); }); renderSettings(); }
  if (d.pstart != null) { const i = +d.pstart; change(() => { plan.periods[i].start = e.target.value; }); }
  if (d.pend != null) { const i = +d.pend; change(() => { plan.periods[i].end = e.target.value; }); }
});
async function calendarClick(el) {
  if (el.dataset.calAdd != null) {
    const url = $('#calUrl').value.trim(), name = $('#calName').value.trim();
    if (!/^(https?|webcals?):\/\//i.test(url)) return toast(t('cal.badUrl'));
    if (!invoke) return toast(t('cal.appOnly'));
    if (calendars().some(c => c.url === url)) return toast(t('cal.already'));
    el.disabled = true; el.textContent = t('cal.adding');
    try {
      const r = await invoke('calendar_fetch', {url, from: addDays(today(), -7), to: addDays(today(), 180)});
      const c = {id: uid(), name: name || r.name || '', url, color: CAL_COLORS[calendars().length % CAL_COLORS.length]};
      change(() => { plan.calendars = [...calendars(), c]; plan.calCache = {...(plan.calCache || {}), [c.id]: {at: Date.now(), events: r.events, error: ''}}; });
      toast(t('cal.added', {name: c.name || t('cal.unnamed'), n: r.events.length}));
    } catch (e) {
      toast(t('cal.error', {e}));
      renderSettings(); $('#calUrl').value = url; $('#calName').value = name;
      return;
    }
    renderSettings();
    return;
  }
  if (el.dataset.calDel) { const id = el.dataset.calDel; change(() => { plan.calendars = calendars().filter(c => c.id !== id); if (plan.calCache) delete plan.calCache[id]; }); }
  if (el.dataset.calColor) { const [id, col] = el.dataset.calColor.split('|'); const c = calendars().find(x => x.id === id); change(() => { c.color = col; }); }
  renderSettings();
}
function setLang(l) { settings.lang = l; applySettings(); }
function setTheme(th) { settings.theme = th; applySettings(); }
function applyLanguage() {
  document.documentElement.lang = lang;
  $$('[data-i18n]').forEach(n => n.textContent = t(n.dataset.i18n));
  buildMenubar(); buildToolbars();
  if (booted) renderAll();
}
let appliedKeys = null;
function applySettings() {
  if (window.AutoHide) AutoHide.set(settings.autoHide);
  if (!THEMES.includes(settings.theme)) settings.theme = 'dark';
  if (window.Shared) Shared.push({theme: settings.theme, lang: settings.lang});
  document.documentElement.dataset.theme = settings.theme;
  if (JSON.stringify(settings.keys || {}) !== appliedKeys) { appliedKeys = JSON.stringify(settings.keys || {}); Shortcuts.apply(MENUS, settings.keys || {}); buildKeymap(); buildToolbars(); }
  const nl = effectiveLang();
  if (nl !== lang) { lang = nl; applyLanguage(); }
  $('#dock').classList.toggle('hidden', !settings.dock);
  $$('[data-act="togglePanels"]').forEach(b => b.classList.toggle('active', settings.dock));
  $$('#dockTabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === settings.dockTab));
  $$('.dpanel').forEach(p => p.classList.toggle('active', p.dataset.panel === settings.dockTab));
  if (booted) { renderDetails(); renderWeekAhead(); updateStatus(); }
  saveSettings();
}
$$('#dockTabs button').forEach(b => b.onclick = () => { settings.dockTab = b.dataset.tab; applySettings(); });

/* ================= Keyboard ================= */
function comboOf(e) {
  let k = e.key;
  if (/^Digit\d$/.test(e.code)) k = e.code.slice(5);
  else if (e.code === 'Comma') k = ',';
  else if (e.code === 'Backslash' || e.code === 'IntlBackslash') k = '\\';
  else if (k.length === 1) k = k.toUpperCase();
  return (e.ctrlKey || e.metaKey ? 'Ctrl+' : '') + (e.shiftKey ? 'Shift+' : '') + (e.altKey ? 'Alt+' : '') + k;
}
const typing = () => { const a = document.activeElement; return a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || a.isContentEditable); };
window.addEventListener('keydown', e => {
  if (window.Shortcuts && Shortcuts.recording) return;
  if (drillKey(e)) return;
  if (drill && !drill.done && settings.view === 'learn' && !typing() && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); return; }
  if (e.key === 'Escape') {
    if ($('#modal').classList.contains('show')) closeModal();
    else if (document.activeElement && document.activeElement.id === 'learnSearch' && learnQuery) { e.preventDefault(); setLearnQuery(''); }
    else if (menuOpen) closeMenus();
    else if (sel) { sel = null; renderAll(); }
    return;
  }
  if (e.ctrlKey && e.altKey) return;
  const combo = comboOf(e);
  if (typing() && ['Ctrl+Z', 'Ctrl+Y', 'Ctrl+Shift+Z', 'Delete', 'Backspace', 'Ctrl+A'].includes(combo)) return;
  if ($('#modal').classList.contains('show')) return;
  const act = KEYMAP[combo];
  if (act) { e.preventDefault(); e.stopPropagation(); run(act); return; }
  if (typing()) return;
  if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { e.preventDefault(); deleteSel(); }
  else if (settings.view === 'calMonth' && /^Arrow/.test(e.key)) { e.preventDefault(); moveCalDay({ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7}[e.key]); }
  else if (settings.view === 'week' && /^Arrow/.test(e.key)) { e.preventDefault(); moveCell(e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0, e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0); }
}, true);

/* Native right-click menus (native.js) */
{
  const item = act => ({id: act, label: t('a.' + act), accel: keyOf(act) || null, enabled: allowed(act)});
  Native.setProvider(e => {
    const row = e.target.closest('[data-task],[data-event],[data-subject],td.c');
    if (row) {
      row.click();
      return [item('deleteSel')];
    }
    const fc = e.target.closest('[data-folder-go]');
    if (fc && settings.view === 'learn' && !drill) {
      ctxFolder = fc.dataset.folderGo;
      return ctxFolder ? [item('learnFolder'), null, item('newFolder'), item('renameFolder'), item('deleteFolder')] : [item('newFolder')];
    }
    if (settings.view === 'learn' && !drill && e.target.closest('#view')) { ctxFolder = settings.learnFolder || ''; return [item('newDeck'), item('newFolder')]; }
    if (e.target.closest('#view')) return [item('newTask'), item('newEvent'), null, item('print')];
    return null;
  });
  Native.setHandler(id => run(id));
}

/* Test hook (like Md's __md / Dt's __dt). */
window.__pl = {AI, Files, get plan() { return plan; }, get sel() { return sel; }, get drill() { return drill; }, get settings() { return settings; }, A, run,
  cleanFolder, allFolders, decksIn, moveDeck, renameFolder, deleteFolder, remindInfo, remindText, checkRemind, snoozeRemind, nextLesson, setView, change, agentEntries, checkAnswer, parseCards, startDrill, drillAnswer, agentCardList, agentTakeCards};

/* ================= Boot ================= */
(async function boot() {
  await loadTexts();
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(STORE)); } catch (e) {}
  if (saved && saved.settings) settings = {...DEF, ...saved.settings};
  // Theme and language shared by all Studio apps (shared.js); the shared values win over this app's own.
  if (window.Shared) await Shared.init({app: 'pl', apply: sh => {
    if (sh.theme) settings.theme = sh.theme;
    if (sh.lang) settings.lang = sh.lang;
    if (booted) applySettings();
  }});
  lang = effectiveLang();
  applyLanguage();
  try {
    let text = null;
    if (invoke) {
      const r = await invoke('plan_load');
      text = r.content; planFile = {stamp: r.stamp, place: r.place, folder: r.folder};
      if (r.note === 'moved') toast(t('sync.moved', {p: r.folder}));
      else if (r.note && r.note.startsWith('taken|')) toast(t('sync.taken', {p: r.note.slice(6)}));
    } else text = saved && saved.plan ? JSON.stringify(saved.plan) : null;
    const p = text ? JSON.parse(text) : null;
    plan = validPlan(p) ? p : newPlan();
    if (!validPlan(p)) { persist(); }
  } catch (e) { plan = newPlan(); toast(t('toast.loadFail', {e})); }
  booted = true;
  applySettings();
  renderAll();
  if (inLife()) applyLife();
  AI.init();
  // The date changes at midnight; the current period every few minutes.
  setInterval(() => { checkRemind(); if (!typing()) { renderView(); updateStatus(); } }, 60000);
  setTimeout(() => checkRemind(), 4000);   // started after the reminder time: remind once now
  refreshCalendars();
  calendarStart();
  setInterval(() => refreshCalendars(), 30 * 60000);
  if (invoke) {
    // A .plan file opened with the app ("Open with") is offered for import.
    invoke('initial_files').then(list => list[0] && importPlan(list[0])).catch(() => {});
    window.__TAURI__.event.listen('open-files', e => e.payload[0] && importPlan(e.payload[0]));
  }
})();
