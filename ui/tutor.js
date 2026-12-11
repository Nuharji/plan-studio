/* Lernhilfe (Study help): the learning tools of a study app, all in one place.
   - KI-Tutor: a chat about anything for school, per subject, in a mode — explain, solve step by step, only hints (you
     find the answer yourself), explain it simply, or check my solution. Photos, screenshots or PDFs of a task or a
     worksheet can go with a question ("homework help"). Follow-up questions keep the conversation; an answer can become
     flashcards or be saved as a file.
   - Lernzettel: a study sheet on any topic (not only from a file), kept here and as Markdown in the subject's folder.
   - Quiz on a topic: a practice test (PTest) on a topic, without an exam.
   - Flashcards on a topic: a new deck that Claude fills.
   - Feedback on your text: an essay, summary, analysis … — strengths, what to improve, corrected passages, roughly the
     grade; follow-up questions like in the chat.
   - Matching game: the cards of a deck as tiles, find the pairs against the clock (best time per deck).
   - Streak and daily goal: days in a row with time learned (timer, practising, tests, game) and today's minutes.
   Kept in plan.tutor: {chats: [{id, kind: 'chat'|'sheet'|'feedback', subject, mode, title, at, msgs: [{role: 'me'|'ai',
   text, files}], file}]}; the daily goal in settings.dailyGoal. Claude only reads; files are written by Plan Studio.
   Loaded before app.js: uses its globals only when called. */
'use strict';
const Tutor = (() => {
  const MODES = ['explain', 'steps', 'hints', 'simple', 'check'];
  const TEXT_KINDS = ['essay', 'summary', 'analysis', 'argument', 'report', 'letter', 'other'];
  const chats = () => (plan.tutor && plan.tutor.chats) || [];
  const chatOf = id => chats().find(c => c.id === id);
  let open = '';            // the chat shown ('' = the overview)
  let draft = '', files = [], busy = {};   // the question being written, its attachments, chats waiting for an answer
  let match = null;         // the matching game being played
  function store(fn) {
    change(() => {
      if (!plan.tutor) plan.tutor = {chats: []};
      if (!plan.tutor.chats) plan.tutor.chats = [];
      fn(plan.tutor);
      // At most 150 conversations; the oldest go first.
      plan.tutor.chats = plan.tutor.chats.sort((a, b) => (b.at || '').localeCompare(a.at || '')).slice(0, 150);
    });
  }
  const redraw = () => {
    if (!booted || settings.view !== 'tutor') return;
    const a = document.activeElement, keep = a && a.id === 'tutorIn' ? [a.selectionStart, a.selectionEnd] : null;
    renderView();
    if (keep) { const i = $('#tutorIn'); if (i) { i.focus(); i.setSelectionRange(keep[0], keep[1]); } }
    const log = $('#tutorLog'); if (log) log.scrollTop = log.scrollHeight;
  };

  /* ==================== Streak and daily goal ==================== */
  const goal = () => Math.max(5, Math.min(600, +settings.dailyGoal || 20));
  function minutesOn(day) { return studyLog().filter(l => l.date === day).reduce((n, l) => n + (+l.minutes || 0), 0); }
  /* Days in a row with time learned, up to today (today not yet learned does not break it). */
  function streak(log = studyLog(), d = today()) {
    const days = new Set(log.filter(l => +l.minutes > 0).map(l => l.date));
    let n = 0, day = days.has(d) ? d : addDays(d, -1);
    while (days.has(day)) { n++; day = addDays(day, -1); }
    return n;
  }
  function streakHtml(compact = false) {
    const d = today(), n = streak(), mins = minutesOn(d), g = goal(), pct = Math.min(100, Math.round(mins / g * 100));
    const week = Array.from({length: 7}, (_, i) => addDays(d, i - 6)).map(x => { const m = minutesOn(x);
      return `<span class="tu-day${m >= g ? ' full' : m ? ' some' : ''}${x === d ? ' today' : ''}" title="${esc(fmtDate(x))}: ${esc(t('study.min', {n: m}))}">${esc(fmtDate(x, {weekday: 'narrow'}))}</span>`; }).join('');
    return `<div class="pcard tu-streak"><h2><span>${n ? '🔥' : '🌱'} ${esc(n ? t(n === 1 ? 'tutor.streak1' : 'tutor.streak', {n}) : t('tutor.streak0'))}</span>
        ${compact ? `<button class="btn-sm" data-act="viewTutor">${esc(t('a.viewTutor'))}</button>` : `<label class="meta">${esc(t('tutor.goal'))} <input type="number" class="field-in tu-goal" data-tu-goal min="5" max="600" step="5" value="${g}"> ${esc(t('study.minutes'))}</label>`}</h2>
      <div class="meta">${esc(mins >= g ? t('tutor.goalDone', {n: mins}) : t('tutor.goalLeft', {n: mins, g, left: g - mins}))}</div>
      <div class="prog"><i style="width:${pct}%"></i></div><div class="tu-week">${week}</div></div>`;
  }
  /* For Today: only once something was learned. */
  const todayCard = () => studyLog().length ? streakHtml(true) : '';

  /* ==================== Asking ==================== */
  const subjName = id => (subj(id) || {}).name || '';
  const transcript = (c, upTo = c.msgs.length) => c.msgs.slice(0, upTo).slice(-14).map(m => `${m.role === 'me' ? t('tutor.who.me') : t('tutor.who.ai')}: ${m.text.slice(0, 6000)}${(m.files || []).length ? '\n' + t('tutor.attached', {list: m.files.join(', ')}) : ''}`).join('\n\n');
  function promptOf(c) {
    const last = c.msgs[c.msgs.length - 1], before = c.msgs.length > 1 ? transcript(c, c.msgs.length - 1) : '';
    const level = (settings.tutorLevel || '').trim();
    const head = c.kind === 'sheet' ? t('tutor.sheetTask', {topic: c.title, subject: subjName(c.subject) || '—'})
      : c.kind === 'feedback' ? t('tutor.feedbackTask', {kind: t('tutor.text.' + (c.textKind || 'other')), subject: subjName(c.subject) || '—', task: c.textTask || '—'})
      : t('tutor.chatTask', {subject: subjName(c.subject) || '—'}) + '\n' + t('tutor.mode.' + (c.mode || 'explain') + '.how');
    return [head, level ? t('tutor.levelIs', {level}) : '', Files.root() ? t('tutor.mayRead') : '',
      before ? t('tutor.before', {text: before}) : '',
      (c.kind === 'chat' || c.msgs.length > 1 ? t('tutor.now') + '\n' : '') + last.text,
      (last.files || []).length ? t('tutor.files', {list: last.files.map(f => '- ' + f).join('\n')}) : ''].filter(Boolean).join('\n\n');
  }
  async function answer(id) {
    const c = chatOf(id); if (!c || busy[id]) return;
    const last = c.msgs[c.msgs.length - 1];
    busy[id] = true; redraw();
    const res = await AI.ask({kind: 'tutor', title: c.title, dir: Files.root(), files: last.files || [], prompt: promptOf(c)});
    delete busy[id];
    if (!res.ok) { if (!res.stopped) toast(t('ai.failed')); if (!res.stopped && res.text) store(() => { const x = chatOf(id); if (x) x.msgs.push({role: 'ai', text: res.text, error: true}); }); redraw(); return; }
    store(() => { const x = chatOf(id); if (x) { x.msgs.push({role: 'ai', text: res.text.trim()}); x.at = new Date().toISOString(); } });
    if (c.kind === 'sheet' && c.msgs.length <= 2) await saveSheet(id, true);
    redraw();
  }
  function start(x) {
    const c = {id: uid(), kind: x.kind || 'chat', subject: x.subject || '', mode: x.mode || settings.tutorMode || 'explain', title: (x.title || '').slice(0, 120) || t('tutor.newChat'),
      at: new Date().toISOString(), msgs: [{role: 'me', text: x.text, files: x.files || []}], ...(x.extra || {})};
    store(d => { d.chats.unshift(c); });
    open = c.id; settings.view = 'tutor'; saveSettings();
    answer(c.id); renderAll();
    return c;
  }
  function send() {
    const text = draft.trim();
    if (!text && !files.length) { const i = $('#tutorIn'); if (i) i.focus(); return; }
    const q = text || t('tutor.lookAt');
    const c = chatOf(open);
    if (!c) { start({text: q, files, subject: settings.tutorSubject || '', title: q.split('\n')[0].slice(0, 80)}); }
    else { if (busy[c.id]) return; store(() => { c.msgs.push({role: 'me', text: q, files}); c.at = new Date().toISOString(); }); answer(c.id); }
    draft = ''; files = [];
    redraw();
  }

  /* Flashcards from a conversation: a new deck of the subject. */
  async function cardsFrom(id) {
    const c = chatOf(id); if (!c) return;
    const prompt = t('tutor.cardsTask', {text: transcript(c).slice(-20000)}) + '\n' + t('ai.formatJson', {f: '{"cards": [{"front": "…", "back": "…"}]}'});
    toast(t('tutor.cardsBusy'));
    const res = await AI.ask({kind: 'tutor:cards', title: t('tutor.cardsFor', {name: c.title}), prompt});
    if (!res.ok) { if (!res.stopped) toast(t('ai.failed')); return; }
    const x = agentCardList({data: AI.jsonOf(res.text)});
    if (!x) { toast(t('ai.noCards')); return; }
    const k = newDeck({name: c.title.slice(0, 80), subject: c.subject});
    const n = addCards(k.id, x.cards);
    toast(t('learn.imported', {n, skip: x.cards.length - n}));
    openDeck(k.id);
  }
  /* The study sheet (the last answer) as Markdown in <school folder>/<subject>/Lernzettel/. */
  async function saveSheet(id, quiet = false) {
    const c = chatOf(id), text = c && [...c.msgs].reverse().find(m => m.role === 'ai' && !m.error);
    if (!text) return;
    const root = Files.root();
    if (!root || !invoke) { if (!quiet) AI.show(c.title, text.text); return; }
    const sep = root.includes('\\') && !root.includes('/') ? '\\' : '/', safe = s => String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/^[.\s]+|[.\s]+$/g, '').slice(0, 80);
    const s = subj(c.subject), dir = [root, s ? safe(s.name) : '', t('tutor.sheetDir')].filter(Boolean).join(sep);
    try {
      const p = await invoke('files_write', {root, dir, name: `${safe(c.title) || 'Lernzettel'}.md`, text: text.text.trim() + '\n'});
      store(() => { c.file = p; });
      toast(t('ai.saved', {name: p.split(/[\\/]/).pop()}));
      Files.reload(p);
    } catch (e) { if (!quiet) toast(String(e)); }
  }

  /* ==================== The small dialogs: sheet, quiz, cards, feedback ==================== */
  let form = null;   // {tool, topic, subject, count, text, kind, task}
  function openTool(tool) {
    if (tool === 'match') return pickMatch();
    form = {tool, topic: '', subject: settings.tutorSubject || '', count: 10, text: '', kind: 'essay', task: ''};
    const subjSel = `<div class="ed-field"><label>${esc(t('ui.subject'))}</label><select data-tf="subject">${subjectOptions(form.subject)}</select></div>`;
    const body = tool === 'feedback'
      ? `<div class="ed-row">${subjSel}<div class="ed-field"><label>${esc(t('tutor.textKind'))}</label><select data-tf="kind">${TEXT_KINDS.map(k => `<option value="${k}">${esc(t('tutor.text.' + k))}</option>`).join('')}</select></div></div>
        <div class="ed-field"><label>${esc(t('tutor.textTask'))}</label><input class="field-in" data-tf="task" placeholder="${esc(t('tutor.textTaskPh'))}" style="width:100%"></div>
        <div class="ed-field"><label>${esc(t('tutor.textIn'))}</label><textarea class="pt-in" data-tf="text" rows="12" placeholder="${esc(t('tutor.textPh'))}"></textarea></div>`
      : `<div class="ed-field"><label>${esc(t('tutor.topic'))}</label><input class="field-in" id="tuTopic" data-tf="topic" placeholder="${esc(t('tutor.topicPh'))}" style="width:100%"></div>
        <div class="ed-row">${subjSel}${tool === 'quiz' ? `<div class="ed-field"><label>${esc(t('tutor.count'))}</label><input type="number" class="field-in" data-tf="count" min="3" max="30" value="10"></div>` : ''}</div>`;
    modal(t('tutor.tool.' + tool), `<div class="coach-up"><p class="meta" style="margin-top:0">${esc(t('tutor.tool.' + tool + '.hint'))}</p>${body}</div>`);
    $('#modalFoot').hidden = false;
    $('#modalFoot').innerHTML = `<span class="flex"></span><button class="btn-sm" data-tf-cancel>${esc(t('confirm.cancel'))}</button><button class="btn-sm primary" data-tf-go>${esc(t('tutor.go.' + tool))}</button>`;
    setTimeout(() => { const i = $('#tuTopic') || document.querySelector('[data-tf="text"]'); if (i) i.focus(); }, 0);
  }
  async function runTool() {
    const f = form; if (!f) return;
    const topic = f.topic.trim();
    if (f.tool === 'feedback') {
      if (f.text.trim().length < 40) { toast(t('tutor.textShort')); return; }
      closeModal(); form = null;
      return start({kind: 'feedback', subject: f.subject, title: (f.task.trim() || t('tutor.text.' + f.kind)).slice(0, 80), text: f.text.trim(), extra: {textKind: f.kind, textTask: f.task.trim()}});
    }
    if (!topic) { toast(t('tutor.needTopic')); const i = $('#tuTopic'); if (i) i.focus(); return; }
    closeModal(); form = null;
    if (f.tool === 'sheet') return start({kind: 'sheet', subject: f.subject, title: topic, text: t('tutor.sheetAsk', {topic})});
    if (f.tool === 'cards') { const k = newDeck({name: topic.slice(0, 80), subject: f.subject}); return AI.deckCards(k); }
    if (f.tool === 'quiz') return quiz(topic, f.subject, Math.max(3, Math.min(30, Math.round(+f.count) || 10)));
  }
  const QUIZ_FORMAT = '{"title": "…", "minutes": 20, "questions": [{"type": "choice", "q": "…", "options": ["…", "…", "…", "…"], "answer": 0, "points": 1, "explain": "…"}, {"type": "open", "q": "…", "answer": "…", "points": 2, "explain": "…"}]}';
  async function quiz(topic, subject, n) {
    const level = (settings.tutorLevel || '').trim();
    const prompt = t('tutor.quizTask', {topic, subject: subjName(subject) || '—', n}) + (level ? '\n' + t('tutor.levelIs', {level}) : '')
      + (Files.root() ? '\n' + t('learn.agentWork') : '') + '\n' + t('ai.formatJson', {f: QUIZ_FORMAT});
    toast(t('ai.working'));
    const title = t('tutor.quizTitle', {topic});
    const res = await AI.ask({kind: 'tutor:quiz', title, dir: Files.root(), prompt});
    if (!res.ok) { if (!res.stopped) toast(t('ai.failed')); return; }
    const data = AI.jsonOf(res.text), questions = PTest.cleanQuestions(data && data.questions);
    if (!questions.length) { toast(t('pt.noQuestions')); return; }
    PTest.add({id: uid(), event: '', deck: '', subject: subject || '', title: data.title ? String(data.title).slice(0, 200) : title, source: 'ai', topic,
      made: today(), minutes: Math.max(5, Math.min(120, Math.round(+data.minutes) || n * 2)), questions, tries: []});
    redraw();
  }

  /* ==================== Matching game ==================== */
  function pickMatch(deckId) {
    const ks = decks().filter(k => k.cards.filter(c => c.front && c.back).length >= 3);
    if (!ks.length) { toast(t('tutor.matchNoDeck')); return; }
    if (deckId && deckOf(deckId)) return startMatch(deckId);
    modal(t('tutor.tool.match'), `<p class="meta" style="margin-top:0">${esc(t('tutor.tool.match.hint'))}</p>
      ${ks.map(k => `<div class="sess"><span class="grow">${chip(subj(k.subject))} ${esc(k.name)}</span><span class="meta">${k.matchBest ? esc(t('tutor.best', {s: k.matchBest})) : ''}</span><button class="btn-sm primary" data-tu-match="${k.id}">${esc(t('tutor.play'))}</button></div>`).join('')}`);
  }
  const PAIRS = 6;
  function startMatch(id) {
    const k = deckOf(id); if (!k) return;
    // The cards known least come first, a few at random so every round is different.
    const cards = shuffle(k.cards.filter(c => c.front && c.back)).sort((a, b) => (a.box || 0) - (b.box || 0)).slice(0, PAIRS * 2);
    const seen = new Set(), pick = [];
    for (const c of shuffle(cards)) { const a = normAnswer(c.front), b = normAnswer(c.back); if (seen.has(a) || seen.has(b)) continue; seen.add(a); seen.add(b); pick.push(c); if (pick.length === PAIRS) break; }
    if (pick.length < 3) { toast(t('tutor.matchNoDeck')); return; }
    const tiles = shuffle(pick.flatMap(c => [{id: c.id + 'a', pair: c.id, text: c.front}, {id: c.id + 'b', pair: c.id, text: c.back}]));
    match = {deck: id, tiles, done: new Set(), sel: null, bad: [], misses: 0, started: Date.now(), end: 0};
    drawMatch();
  }
  const secs = m => ((m.end || Date.now()) - m.started) / 1000;
  function drawMatch() {
    const m = match, k = m && deckOf(m.deck); if (!k) return;
    const finished = m.done.size === m.tiles.length / 2;
    modal(t('tutor.matchTitle', {name: k.name}), `<div class="tu-match" id="tuMatch">
      <div class="meta">${esc(finished ? t('tutor.matchDone', {s: secs(m).toFixed(1), misses: m.misses}) : t('tutor.matchHelp'))}${k.matchBest ? ' · ' + esc(t('tutor.best', {s: k.matchBest})) : ''}</div>
      <div class="tu-tiles">${m.tiles.map(x => `<button class="tu-tile${m.done.has(x.pair) ? ' gone' : m.sel === x.id ? ' on' : m.bad.includes(x.id) ? ' bad' : ''}" data-tu-tile="${x.id}"${m.done.has(x.pair) ? ' disabled' : ''}>${esc(x.text)}</button>`).join('')}</div></div>`);
    $('#modalFoot').hidden = false;
    $('#modalFoot').innerHTML = `<span class="meta" id="tuClock">${finished ? '' : esc(t('tutor.secs', {s: secs(m).toFixed(0)}))}</span><span class="flex"></span>
      ${finished ? `<button class="btn-sm" data-tu-match-close>${esc(t('tutor.close'))}</button><button class="btn-sm primary" data-tu-match="${k.id}">${esc(t('tutor.again'))}</button>` : `<button class="btn-sm" data-tu-match-close>${esc(t('learn.stop'))}</button>`}`;
  }
  function tile(id) {
    const m = match; if (!m || m.end) return;
    const x = m.tiles.find(y => y.id === id); if (!x || m.done.has(x.pair)) return;
    m.bad = [];
    if (!m.sel) m.sel = id;
    else if (m.sel === id) m.sel = null;
    else {
      const a = m.tiles.find(y => y.id === m.sel);
      if (a.pair === x.pair) m.done.add(x.pair); else { m.misses++; m.bad = [a.id, x.id]; }
      m.sel = null;
    }
    if (m.done.size === m.tiles.length / 2) finishMatch();
    drawMatch();
  }
  function finishMatch() {
    const m = match; m.end = Date.now();
    const k = deckOf(m.deck), s = Math.round(secs(m) * 10) / 10, minutes = Math.round(secs(m) / 60);
    // A miss costs a second, so guessing does not win.
    const score = Math.round((s + m.misses) * 10) / 10;
    change(() => {
      if (!k.matchBest || score < k.matchBest) k.matchBest = score;
      if (minutes >= 1) plan.studyLog = [...studyLog(), {date: today(), subject: k.subject || '', event: k.event || '', minutes, deck: k.id}].filter(l => l.date >= addDays(today(), -400));
    });
  }
  setInterval(() => { const c = $('#tuClock'); if (c && match && !match.end && $('#tuMatch')) c.textContent = t('tutor.secs', {s: secs(match).toFixed(0)}); }, 500);

  /* ==================== The view ==================== */
  const TOOLS = [['chat', '💬'], ['photo', '📷'], ['sheet', '📝'], ['quiz', '❓'], ['cards', '🗂️'], ['feedback', '✍️'], ['match', '🧩']];
  function view() {
    const c = chatOf(open);
    if (open && !c) open = '';
    const block = !invoke ? t('ai.appOnly') : AI.blocker() ? t(AI.blocker()) : '';
    const note = block ? `<div class="files-note">${esc(block)} ${invoke ? `<button class="btn-sm" data-ai-set>${esc(t('ai.settings'))}</button>` : ''}</div>` : '';
    return c ? chatView(c, note) : overview(note);
  }
  function overview(note) {
    const list = chats(), when = iso => iso ? relDay(iso.slice(0, 10)) : '';
    const icon = {chat: '💬', sheet: '📝', feedback: '✍️'};
    const quizzes = (plan.tests || []).filter(x => x.topic && !x.event && !x.coach).slice(-6).reverse();
    return `<div class="view-title"><h1>${esc(t('view.tutor'))}</h1><span class="sub">${esc(t('tutor.hint'))}</span></div>${note}
      <div class="cards">${streakHtml()}
        <div class="pcard"><h2>${esc(t('tutor.ask'))}</h2>${composer(null)}</div></div>
      <div class="tu-tools">${TOOLS.map(([k, i]) => `<button class="tu-tool" data-tu-tool="${k}"><span class="tu-ic">${i}</span><b>${esc(t('tutor.tool.' + k))}</b><span class="meta">${esc(t('tutor.tool.' + k + '.short'))}</span></button>`).join('')}</div>
      <div class="cards">
        <div class="pcard"><h2>${esc(t('tutor.recent'))}</h2>${list.length ? list.slice(0, 25).map(x => `<div class="sess tu-row" data-tu-open="${x.id}"><span>${icon[x.kind] || '💬'}</span>
            <span class="grow">${esc(x.title)}${busy[x.id] ? ` <span class="badge warn">${esc(t('agent.running'))}</span>` : ''}</span>${subj(x.subject) ? chip(subj(x.subject)) : ''}<span class="meta">${esc(when(x.at))}</span></div>`).join('')
          : `<div class="empty-s">${esc(t('tutor.none'))}</div>`}</div>
        ${quizzes.length ? `<div class="pcard"><h2>${esc(t('tutor.quizzes'))}</h2>${quizzes.map(x => { const last = (x.tries || []).slice(-1)[0];
          return `<div class="sess"><span class="grow">${esc(x.title)}</span>${last ? `<span class="badge">${Math.round(last.points / (last.max || 1) * 100)} %</span>` : ''}<button class="btn-sm" data-tu-test="${x.id}">${esc(t(last ? 'tutor.retake' : 'tutor.take'))}</button></div>`; }).join('')}</div>` : ''}
      </div>`;
  }
  function composer(c) {
    const waiting = c && busy[c.id];
    return `<div class="tu-compose" data-tu-drop>
      ${c ? '' : `<div class="ed-row"><select data-tu-set="tutorSubject" title="${esc(t('ui.subject'))}">${subjectOptions(settings.tutorSubject || '')}</select>
        <select data-tu-set="tutorMode" title="${esc(t('tutor.modeL'))}">${MODES.map(m => `<option value="${m}"${(settings.tutorMode || 'explain') === m ? ' selected' : ''}>${esc(t('tutor.mode.' + m))}</option>`).join('')}</select>
        <input class="field-in tu-level" data-tu-set="tutorLevel" value="${esc(settings.tutorLevel || '')}" placeholder="${esc(t('tutor.levelPh'))}" title="${esc(t('tutor.levelHint'))}"></div>`}
      <textarea class="pt-in" id="tutorIn" rows="${c ? 2 : 4}" placeholder="${esc(t(c ? 'tutor.followPh' : 'tutor.askPh'))}">${esc(draft)}</textarea>
      ${files.length ? `<div class="tu-files">${files.map((f, i) => `<span class="badge">📎 ${esc(f.split(/[\\/]/).pop())} <button class="tu-x" data-tu-rm="${i}" title="${esc(t('cal.remove'))}">✕</button></span>`).join('')}</div>` : ''}
      <div class="tu-bar"><button class="btn-sm" data-tu-pick title="${esc(t('tutor.attachHint'))}">📎 ${esc(t('tutor.attach'))}</button><span class="meta grow">${esc(t('tutor.sendHint'))}</span>
        <button class="btn-sm primary" data-tu-send${waiting ? ' disabled' : ''}>${esc(t('tutor.send'))}</button></div></div>`;
  }
  function chatView(c, note) {
    const s = subj(c.subject), waiting = busy[c.id];
    const msgs = c.msgs.map((m, i) => m.role === 'me'
      ? `<div class="tu-msg me">${i === 0 && c.kind === 'feedback' ? `<details><summary>${esc(t('tutor.yourText', {n: m.text.length}))}</summary><div class="ai-answer">${esc(m.text)}</div></details>` : `<div class="ai-answer">${esc(m.text)}</div>`}
          ${(m.files || []).length ? `<div class="tu-files">${m.files.map(f => `<span class="badge">📎 ${esc(f.split(/[\\/]/).pop())}</span>`).join('')}</div>` : ''}</div>`
      : `<div class="tu-msg ai${m.error ? ' warn-row' : ''}"><div class="ai-answer">${Coach.md(m.text)}</div>
          ${m.error ? '' : `<div class="tu-acts"><button class="btn-sm" data-tu-show="${c.id}|${i}">${esc(t('tutor.saveCopy'))}</button></div>`}</div>`).join('');
    return `<div class="view-title"><button class="btn-sm" data-tu-back>‹ ${esc(t('view.tutor'))}</button><h1>${esc(c.title)}</h1>
        <span class="sub">${chip(s)} ${esc(c.kind === 'chat' ? t('tutor.mode.' + (c.mode || 'explain')) : t('tutor.kind.' + c.kind))}</span></div>${note}
      <div class="quick">${c.kind === 'chat' ? `<select data-tu-mode="${c.id}" title="${esc(t('tutor.modeL'))}">${MODES.map(m => `<option value="${m}"${(c.mode || 'explain') === m ? ' selected' : ''}>${esc(t('tutor.mode.' + m))}</option>`).join('')}</select>` : ''}
        <button class="btn-sm" data-tu-cards="${c.id}"${c.msgs.some(m => m.role === 'ai' && !m.error) && !AI.running('tutor:cards') ? '' : ' disabled'}>🗂️ ${esc(t('tutor.toCards'))}</button>
        ${c.kind === 'sheet' ? (c.file ? `<button class="btn-sm" data-ai-open="${esc(c.file)}">${esc(t('files.open'))}</button>` : `<button class="btn-sm" data-tu-sheet="${c.id}"${Files.root() ? '' : ' disabled'}>${esc(t('tutor.saveSheet'))}</button>`) : ''}
        ${waiting ? `<span class="badge warn">${esc(t('tutor.thinking'))}</span>` : ''}<span class="flex"></span><button class="btn-sm" data-tu-del="${c.id}">${esc(t('a.delete'))}</button></div>
      <div class="tu-log" id="tutorLog">${msgs}${waiting ? `<div class="tu-msg ai"><span class="meta">${esc(t('tutor.thinking'))}</span></div>` : ''}</div>
      ${composer(c)}`;
  }

  /* ---- Attachments: picked, pasted or dropped (images and PDFs) ---- */
  async function addFiles(list) {
    const ok = [...list].filter(f => /^image\//.test(f.type) || f.type === 'application/pdf' || /\.(png|jpe?g|gif|webp|pdf)$/i.test(f.name || ''));
    for (const f of ok) {
      const ext = (/\.(png|jpe?g|gif|webp|pdf)$/i.exec(f.name || '') || [])[1] || ({'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'application/pdf': 'pdf'}[f.type] || 'png');
      try { files.push(await invoke('ai_save_upload', {name: 'aufgabe.' + ext.toLowerCase(), data: [...new Uint8Array(await f.arrayBuffer())]})); } catch (e) { toast(String(e)); }
    }
    if (!ok.length) toast(t('coach.noUpload'));
    redraw();
  }

  /* ---- Events ---- */
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-tu-tool],[data-tu-open],[data-tu-back],[data-tu-send],[data-tu-pick],[data-tu-rm],[data-tu-cards],[data-tu-sheet],[data-tu-del],[data-tu-show],[data-tu-test],[data-tu-match],[data-tu-match-close],[data-tu-tile],[data-tf-go],[data-tf-cancel]');
    if (!b || b.disabled) return;
    const d = b.dataset;
    if (d.tuTool) {
      if (d.tuTool === 'chat' || d.tuTool === 'photo') {
        open = ''; if (d.tuTool === 'chat' && settings.view === 'tutor') { const i = $('#tutorIn'); if (i) return i.focus(); }
        setView('tutor');
        if (d.tuTool === 'photo') { settings.tutorMode = settings.tutorMode === 'hints' ? 'hints' : 'steps'; saveSettings(); pick(); }
        setTimeout(() => { const i = $('#tutorIn'); if (i) i.focus(); }, 0);
      } else openTool(d.tuTool);
    }
    else if (d.tuOpen) { open = d.tuOpen; draft = ''; files = []; redraw(); }
    else if (d.tuBack !== undefined) { open = ''; draft = ''; files = []; redraw(); }
    else if (d.tuSend !== undefined) send();
    else if (d.tuPick !== undefined) pick();
    else if (d.tuRm !== undefined) { files.splice(+d.tuRm, 1); redraw(); }
    else if (d.tuCards) cardsFrom(d.tuCards);
    else if (d.tuSheet) saveSheet(d.tuSheet);
    else if (d.tuDel) { const c = chatOf(d.tuDel); if (c) ask(t('tutor.deleteAsk', {name: c.title})).then(ok => { if (ok) { store(x => { x.chats = x.chats.filter(y => y.id !== c.id); }); open = ''; redraw(); } }); }
    else if (d.tuShow) { const [id, i] = d.tuShow.split('|'), c = chatOf(id), m = c && c.msgs[+i]; if (m) AI.show(c.title, m.text); }
    else if (d.tuTest) PTest.open(d.tuTest);
    else if (d.tuMatch) startMatch(d.tuMatch);
    else if (d.tuMatchClose !== undefined) { match = null; closeModal(); }
    else if (d.tuTile) tile(d.tuTile);
    else if (d.tfGo !== undefined) runTool();
    else if (d.tfCancel !== undefined) { form = null; closeModal(); }
  });
  function pick() {
    if (!invoke) { toast(t('ai.appOnly')); return; }
    invoke('ai_pick_uploads').then(paths => { files.push(...paths); redraw(); }).catch(err => toast(String(err)));
  }
  document.addEventListener('input', e => {
    if (e.target.id === 'tutorIn') draft = e.target.value;
    const k = e.target.dataset && e.target.dataset.tf;
    if (k && form) form[k] = e.target.value;
  });
  document.addEventListener('change', e => {
    const d = e.target.dataset || {};
    if (d.tuSet) { settings[d.tuSet] = e.target.value; saveSettings(); }
    if (d.tuMode) { const c = chatOf(d.tuMode); if (c) store(() => { c.mode = e.target.value; }); settings.tutorMode = e.target.value; saveSettings(); redraw(); }
    if (d.tuGoal !== undefined) { settings.dailyGoal = Math.max(5, Math.min(600, Math.round(+e.target.value) || 20)); saveSettings(); redraw(); }
    if (d.tf && form) form[d.tf] = e.target.value;
  });
  document.addEventListener('keydown', e => {
    if (e.target.id === 'tutorIn' && e.key === 'Enter' && !e.shiftKey && !e.altKey) { e.preventDefault(); send(); }
    if (e.target.id === 'tuTopic' && e.key === 'Enter') { e.preventDefault(); runTool(); }
  });
  // Photos and PDFs dropped onto (or pasted into) the question box.
  document.addEventListener('dragover', e => { if (settings.view === 'tutor' && e.target.closest && e.target.closest('[data-tu-drop]') && [...(e.dataTransfer.items || [])].some(i => i.kind === 'file')) e.preventDefault(); });
  document.addEventListener('drop', e => { if (settings.view !== 'tutor' || !invoke || !e.target.closest || !e.target.closest('[data-tu-drop]') || !e.dataTransfer.files.length) return; e.preventDefault(); e.stopPropagation(); addFiles(e.dataTransfer.files); });
  document.addEventListener('paste', e => { if (e.target.id !== 'tutorIn' || !invoke || !e.clipboardData) return; const f = [...e.clipboardData.files]; if (f.length) { e.preventDefault(); addFiles(f); } });

  return {view, todayCard, streak, openTool, pickMatch, MODES, get open() { return open; }};
})();
