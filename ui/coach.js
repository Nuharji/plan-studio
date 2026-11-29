/* Test-Coach: learns how a teacher sets and marks tests, and how you answer them.
   - "Analyse a test": photos, scans or a PDF of a test you got back → Claude reads it and writes (1) a transcript into
     <subject folder>/Test-Coach/Tests/ and (2) the teacher profile <subject folder>/Test-Coach/<teacher>.md — how the
     teacher sets tests, how they mark, your answer style, your mistakes by kind and your training goals. A new test is
     merged into the profile (the version before is kept as a hidden .bak). The originals are copied to Tests/Originale.
   - "Practice test": a test on a topic in exactly that teacher's style (a PTest with `coach` = the profile), also saved
     as Markdown in Test-Coach/Probetests/ (test and marking scheme apart).
   - "Mark like the teacher": after handing in, Claude marks the open questions the way the teacher would (points,
     comments in the teacher's tone, grade) plus a coach part with full-marks versions of your own answers.
   - "Answer training": one task at a time for one training goal; you answer, get marked, rework until full marks.
   Claude only reads (the profile, the tests, the subject folder); every file is written by Plan Studio.
   Kept in plan.coach: {profiles: [{id, subject, teacher, folder, created, updated, tests, practice, trainings, goals}],
   log: [{id, profile, at, kind: 'test'|'practice'|'training', title, points, max, grade, note, text, file}]}.
   Loaded before app.js: uses its globals only when called. */
'use strict';
const Coach = (() => {
  const data = () => plan.coach || {profiles: [], log: []};
  const profiles = () => data().profiles || [];
  const logOf = id => (data().log || []).filter(x => x.profile === id);
  const profileOf = id => profiles().find(p => p.id === id);
  const sameName = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
  const find = (subject, teacher) => profiles().find(p => p.subject === subject && sameName(p.teacher, teacher));
  /* The profile of a subject, when there is one (the one updated last if there are several teachers). */
  const profileFor = subject => profiles().filter(p => p.subject === subject).sort((a, b) => (b.updated || '').localeCompare(a.updated || ''))[0] || null;
  function store(fn) {
    change(() => {
      if (!plan.coach) plan.coach = {profiles: [], log: []};
      if (!plan.coach.log) plan.coach.log = [];
      fn(plan.coach);
      plan.coach.log = plan.coach.log.slice(-300);
    });
  }

  /* ---- Paths: <school folder>/<subject>/Test-Coach/<teacher>.md ---- */
  const safe = s => String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/^[.\s]+|[.\s]+$/g, '').slice(0, 80);
  const sep = () => (Files.root() || '').includes('\\') && !(Files.root() || '').includes('/') ? '\\' : '/';
  const join = (...parts) => parts.filter(Boolean).join(sep());
  const coachDir = p => join(Files.root(), p.folder, 'Test-Coach');
  const profilePath = p => join(coachDir(p), safe(p.teacher) + '.md');
  const testsDir = p => join(coachDir(p), 'Tests');
  const practiceDir = p => join(coachDir(p), 'Probetests');
  const subjectDir = p => join(Files.root(), p.folder);
  /* The folder of a subject: an existing one named like it (or its short name), else its name. */
  async function folderFor(s) {
    const list = await invoke('files_list', {root: Files.root(), dir: Files.root()}).catch(() => []);
    const hit = list.find(e => e.isDir && (sameName(e.name, s.name) || (s.short && sameName(e.name, s.short))));
    return hit ? hit.name : safe(s.name) || 'Schule';
  }
  async function readProfile(p) { return invoke('files_text', {root: Files.root(), path: profilePath(p)}).catch(() => ''); }

  /* ---- What Claude sends back: parts headed "=====NAME=====" ---- */
  function parts(text) {
    const out = {}; let cur = null;
    for (const line of String(text || '').split('\n')) {
      const m = /^\s*={3,}\s*([A-Za-z]+)\s*={3,}\s*$/.exec(line);
      if (m) { cur = m[1].toUpperCase(); out[cur] = []; continue; }
      if (cur) out[cur].push(line);
    }
    for (const k in out) out[k] = out[k].join('\n').trim().replace(/^```[a-z]*\s*\n([\s\S]*?)\n```$/i, '$1').trim();
    return out;
  }
  const num = v => { const n = parseFloat(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : null; };
  const fmtNum = v => v == null ? '–' : lang === 'de' ? String(v).replace('.', ',') : String(v);

  /* A little Markdown with tables (the profile is mostly tables). */
  function md(text) {
    const lines = String(text || '').split('\n'), out = [];
    for (let i = 0; i < lines.length;) {
      if (/^\s*\|/.test(lines[i])) {
        const rows = [];
        while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(lines[i++]);
        const cells = r => r.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
        const body = rows.filter(r => !/^\s*\|[\s:|-]+\|\s*$/.test(r)).map(cells);
        const inline = s => AI.mdLite(s).replace(/\n/g, ' ');
        out.push(`<table class="md-table">${body.map((r, j) => `<tr>${r.map(c => j === 0 && rows.length > 1 ? `<th>${inline(c)}</th>` : `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</table>`);
      } else {
        const chunk = [];
        while (i < lines.length && !/^\s*\|/.test(lines[i])) chunk.push(lines[i++]);
        out.push(AI.mdLite(chunk.join('\n')));
      }
    }
    return out.join('');
  }

  /* A row in the profile's part "7. Training & practice tests" (added here, without Claude). */
  function addRow(text, cells) {
    const row = '| ' + cells.map(c => String(c ?? '').replace(/\|/g, '/').replace(/\s*\n\s*/g, ' ')).join(' | ') + ' |';
    const lines = String(text || '').split('\n');
    // Part 7 by its number, else by its name ("Training & …", not "Trainingsziele" / "Training goals").
    let i = lines.findIndex(l => /^##\s*7\b/.test(l));
    if (i < 0) i = lines.findIndex(l => /^##\s.*(Training\s*&|Probetest|practice test)/i.test(l));
    if (i < 0) return text.trimEnd() + `\n\n## 7. ${t('coach.md.training')}\n${t('coach.md.trainingHead')}\n|---|---|---|---|---|---|\n${row}\n`;
    let j = i + 1;
    while (j < lines.length && !/^##\s/.test(lines[j])) j++;
    let k = j;
    while (k > i + 1 && !lines[k - 1].trim()) k--;
    if (!lines.slice(i + 1, k).some(l => /^\s*\|/.test(l))) lines.splice(k, 0, t('coach.md.trainingHead'), '|---|---|---|---|---|---|'), k += 2;
    lines.splice(k, 0, row);
    return lines.join('\n');
  }
  async function logRow(p, cells) {
    const old = await readProfile(p);
    if (!old.trim()) return;
    await invoke('files_write_profile', {root: Files.root(), path: profilePath(p), text: addRow(old, cells).trimEnd() + '\n'}).catch(e => toast(String(e)));
  }

  /* ---- Can it run? (app, school folder, Claude) ---- */
  function ready() {
    if (!invoke) { toast(t('ai.appOnly')); return false; }
    if (!Files.root()) { toast(t('coach.noRoot')); setView('files'); return false; }
    return true;
  }

  /* ==================== Analyse a test ==================== */
  let up = null;   // the dialog: {subject, teacher, files: [], note}
  function openAnalyse(subject = '', teacher = '') {
    if (!ready()) return;
    const s = subj(subject);
    up = {subject, teacher: teacher || (s && s.teacher) || '', files: [], note: ''};
    drawAnalyse();
  }
  function drawAnalyse() {
    const teachers = [...new Set([...profiles().map(p => p.teacher), ...plan.subjects.map(s => s.teacher)].filter(Boolean))];
    modal(t('coach.analyse'), `<div id="coachUp" class="coach-up">
      <p class="meta" style="margin-top:0">${esc(t('coach.analyseIntro'))}</p>
      <div class="ed-row"><div class="ed-field"><label>${esc(t('ui.subject'))}</label><select data-cu="subject">${subjectOptions(up.subject)}</select></div>
        <div class="ed-field"><label>${esc(t('coach.teacher'))}</label><input class="field-in" data-cu="teacher" list="coachTeachers" value="${esc(up.teacher)}" placeholder="${esc(t('coach.teacherPh'))}">
          <datalist id="coachTeachers">${teachers.map(x => `<option value="${esc(x)}">`).join('')}</datalist></div></div>
      ${up.subject && up.teacher && find(up.subject, up.teacher) ? `<p class="meta">${esc(t('coach.mergeHint', {n: find(up.subject, up.teacher).tests || 0}))}</p>` : ''}
      <div class="coach-drop" data-coach-drop>${up.files.length ? up.files.map((f, i) => `<div class="sess"><span class="grow" title="${esc(f)}">${esc(f.split(/[\\/]/).pop())}</span><button class="btn-sm" data-cu-rm="${i}">✕</button></div>`).join('') : `<div class="empty-s">${esc(t('coach.dropHint'))}</div>`}
        <p class="pick-btns"><button class="btn-sm" data-cu-pick>${esc(t('coach.pick'))}</button></p></div>
      <div class="ed-field"><label>${esc(t('coach.note'))}</label><textarea class="pt-in" data-cu="note" rows="2" placeholder="${esc(t('coach.notePh'))}">${esc(up.note)}</textarea></div></div>`);
    $('#modalFoot').hidden = false;
    $('#modalFoot').innerHTML = `<span class="flex"></span><button class="btn-sm" data-cu-cancel>${esc(t('confirm.cancel'))}</button>
      <button class="btn-sm primary" data-cu-go${AI.running('coach:analyse') ? ' disabled' : ''}>${esc(t(AI.running('coach:analyse') ? 'coach.busy' : 'coach.analyseGo'))}</button>`;
  }
  async function addUploads(files) {
    const ok = [...files].filter(f => /^image\//.test(f.type) || f.type === 'application/pdf' || /\.(png|jpe?g|gif|webp|pdf)$/i.test(f.name || ''));
    for (const f of ok) {
      const ext = (/\.(png|jpe?g|gif|webp|pdf)$/i.exec(f.name || '') || [])[1] || ({'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'application/pdf': 'pdf'}[f.type] || 'png');
      try { up.files.push(await invoke('ai_save_upload', {name: 'test.' + ext.toLowerCase(), data: [...new Uint8Array(await f.arrayBuffer())]})); } catch (e) { toast(String(e)); }
    }
    if (!ok.length) toast(t('coach.noUpload'));
    drawAnalyse();
  }
  function template(subject, teacher) { return t('coach.template', {subject, teacher, date: today()}); }

  async function analyse() {
    const s = subj(up.subject), teacher = up.teacher.trim();
    if (!s) { toast(t('coach.needSubject')); return; }
    if (!teacher) { toast(t('coach.needTeacher')); return; }
    if (!up.files.length) { toast(t('coach.needFiles')); return; }
    const job = {...up, teacher};
    closeModal(); up = null;
    let p = find(s.id, teacher);
    const draft = p || {id: uid(), subject: s.id, teacher, folder: await folderFor(s), created: today(), tests: 0, practice: 0, trainings: 0, goals: []};
    const old = p ? await readProfile(draft) : '';
    const files = job.files.map(f => '- ' + f).join('\n');
    const known = old.trim() ? t('coach.knownProfile', {path: profilePath(draft), tests: testsDir(draft)}) : t('coach.newProfile');
    const how = old.trim() ? t('coach.profileMerge') : t('coach.profileNew', {template: template(s.name, teacher)});
    const prompt = t('coach.analyseTask', {subject: s.name, teacher, files, known, how, today: today()}) + (job.note.trim() ? '\n' + t('coach.analyseNote', {text: job.note.trim()}) : '');
    const title = t('coach.analyseTitle', {teacher, subject: s.name});
    toast(t('coach.working')); renderView();
    const res = await AI.ask({kind: 'coach:analyse', title, dir: subjectDir(draft), files: [...job.files, ...(old.trim() ? [profilePath(draft)] : [])], prompt});
    renderView();
    if (!res.ok) { if (!res.stopped) AI.show(title, res.text || t('ai.failed')); return; }
    const x = parts(res.text), meta = AI.jsonOf(x.META) || {};
    if (!x.PROFILE || !/^#/m.test(x.PROFILE)) { AI.show(title, res.text); toast(t('coach.badAnswer')); return; }
    const date = validIso(meta.date) ? meta.date : today(), topic = safe(meta.topic) || t('coach.test');
    let profileFile = '', transcript = '';
    try {
      // A merged profile much shorter than the one before would lose things: then it goes next to it instead.
      if (old.trim() && x.PROFILE.length < old.length * 0.6) {
        profileFile = await invoke('files_write', {root: Files.root(), dir: coachDir(draft), name: `${safe(teacher)} – ${t('coach.newVersion')}.md`, text: x.PROFILE + '\n'});
        toast(t('coach.keptOld'));
      } else profileFile = await invoke('files_write_profile', {root: Files.root(), path: profilePath(draft), text: x.PROFILE + '\n'});
      if (x.TRANSCRIPT) transcript = await invoke('files_write', {root: Files.root(), dir: testsDir(draft), name: `${date}_${topic}.md`, text: x.TRANSCRIPT + '\n'});
      await invoke('files_import', {root: Files.root(), paths: job.files, into: join(testsDir(draft), t('coach.originals'))}).catch(() => {});
    } catch (e) { toast(String(e)); AI.show(title, res.text); return; }
    const goals = (Array.isArray(meta.goals) ? meta.goals : []).map(g => String(g).trim().slice(0, 240)).filter(Boolean).slice(0, 6);
    const entry = {id: uid(), profile: draft.id, at: new Date().toISOString(), kind: 'test', title: topic, date, points: num(meta.points), max: num(meta.max), grade: String(meta.grade || '').slice(0, 20), text: x.SUMMARY || '', file: transcript};
    store(c => {
      let q = c.profiles.find(y => y.id === draft.id);
      if (!q) { q = draft; c.profiles.push(q); }
      q.tests = (q.tests || 0) + 1; q.updated = today();
      if (goals.length) q.goals = goals;
      c.log.push(entry);
    });
    Files.reload(profileFile);
    showResult(entry);
  }
  function showResult(entry) {
    const p = profileOf(entry.profile); if (!p) return;
    const s = subj(p.subject);
    modal(t('coach.resultTitle', {teacher: p.teacher, topic: entry.title}), `<div class="coach-res">
      <p><b>${esc(s ? s.name : '')} · ${esc(p.teacher)}</b>${entry.max ? ` · ${esc(fmtNum(entry.points))} / ${esc(fmtNum(entry.max))}` : ''}${entry.grade ? ` · ${esc(t('coach.grade', {g: entry.grade}))}` : ''}</p>
      <div class="ai-answer">${md(entry.text || '')}</div></div>`);
    $('#modalFoot').hidden = false;
    $('#modalFoot').innerHTML = `${entry.file ? `<button class="btn-sm" data-ai-open="${esc(entry.file)}">${esc(t('coach.transcript'))}</button>` : ''}<span class="flex"></span>
      <button class="btn-sm" data-coach-profile="${p.id}">${esc(t('coach.showProfile'))}</button>
      <button class="btn-sm primary" data-coach-ptest="${p.id}|${entry.title}">${esc(t('coach.ptestOn'))}</button>`;
  }

  /* ==================== Profile ==================== */
  async function showProfile(id) {
    const p = profileOf(id); if (!p || !ready()) return;
    const text = await readProfile(p);
    modal(t('coach.profileTitle', {teacher: p.teacher}), text.trim() ? `<div class="ai-answer coach-profile">${md(text)}</div>` : `<div class="empty-s">${esc(t('coach.profileMissing', {path: profilePath(p)}))}</div>`);
    $('.modal').classList.add('wide');
    $('#modalFoot').hidden = false;
    $('#modalFoot').innerHTML = `<button class="btn-sm danger-btn" data-coach-forget="${p.id}">${esc(t('coach.forget'))}</button><span class="flex"></span>
      ${text.trim() ? `<button class="btn-sm" data-coach-reveal="${p.id}">${esc(t('coach.reveal'))}</button><button class="btn-sm" data-ai-open="${esc(profilePath(p))}">${esc(t('files.open'))}</button>` : ''}`;
  }
  function forget(id) {
    const p = profileOf(id); if (!p) return;
    ask(t('coach.forgetAsk', {teacher: p.teacher})).then(ok => {
      if (!ok) return;
      store(c => { c.profiles = c.profiles.filter(x => x.id !== id); c.log = c.log.filter(x => x.profile !== id); });
      closeModal();
    });
  }

  /* ==================== Practice test in the teacher's style ==================== */
  function askTopic(id, topic = '', event = '') {
    const p = profileOf(id); if (!p || !ready()) return;
    const exams = plan.events.filter(e => e.subject === p.subject && STUDY_TYPES.includes(e.type) && validIso(e.date) && e.date >= today()).sort((a, b) => a.date.localeCompare(b.date));
    const ev = event ? eventOf(event) : null;
    modal(t('coach.ptestTitle', {teacher: p.teacher}), `<div id="coachTopic">
      <div class="ed-field"><label>${esc(t('coach.topic'))}</label><input class="field-in" id="coachTopicIn" style="width:100%" value="${esc(topic || (ev ? [ev.title, ...(ev.topics || []).map(x => x.text)].filter(Boolean).join(', ') : ''))}" placeholder="${esc(t('coach.topicPh'))}"></div>
      ${exams.length ? `<div class="ed-field"><label>${esc(t('coach.forExam'))}</label><select id="coachExam"><option value="">${esc(t('coach.noExam'))}</option>${exams.map(e => `<option value="${e.id}"${e.id === event ? ' selected' : ''}>${esc(fmtDate(e.date))} · ${esc(e.title || t('type.' + e.type))}</option>`).join('')}</select></div>` : ''}
      <p class="meta">${esc(t('coach.ptestHint'))}</p></div>`);
    $('#modalFoot').hidden = false;
    $('#modalFoot').innerHTML = `<span class="flex"></span><button class="btn-sm primary" data-coach-ptest-go="${p.id}"${AI.running('coach:ptest') ? ' disabled' : ''}>${esc(t(AI.running('coach:ptest') ? 'coach.busy' : 'coach.ptestGo'))}</button>`;
    setTimeout(() => { const i = $('#coachTopicIn'); if (i) i.focus(); }, 0);
  }
  const FORMAT = '{"title": "…", "header": "Probetest (Übung) · …", "minutes": 45, "questions": [{"type": "open", "q": "1a) …", "answer": "…", "points": 4, "explain": "…"}, {"type": "choice", "q": "…", "options": ["…", "…", "…", "…"], "answer": 0, "points": 1, "explain": "…"}]}';
  async function makeTest(id, topic, event = '') {
    const p = profileOf(id), s = p && subj(p.subject); if (!p || !ready()) return;
    if (!topic.trim()) { toast(t('coach.needTopic')); return; }
    closeModal();
    const ev = event ? eventOf(event) : null;
    const exam = ev ? t('coach.examInfo', {what: [t('type.' + ev.type), fmtDate(ev.date), ev.title, (ev.topics || []).map(x => x.text).join(', '), (ev.notes || '').slice(0, 600)].filter(Boolean).join(' · '), mins: ev.minutes || ''}) : '';
    const prompt = t('coach.ptestTask', {topic: topic.trim(), subject: s ? s.name : '', teacher: p.teacher, path: profilePath(p), tests: testsDir(p), dir: subjectDir(p), exam})
      + '\n' + t('ai.formatJson', {f: FORMAT});
    const title = t('coach.ptestName', {topic: topic.trim().slice(0, 60), teacher: p.teacher});
    toast(t('coach.working')); renderView(); renderDetails();
    const res = await AI.ask({kind: 'coach:ptest', title, dir: subjectDir(p), files: [profilePath(p)], prompt});
    renderView(); renderDetails();
    if (!res.ok) { if (!res.stopped) toast(t('ai.failed')); return; }
    const d = AI.jsonOf(res.text), questions = PTest.cleanQuestions(d && d.questions);
    if (!questions.length) { toast(t('pt.noQuestions')); return; }
    const header = String(d.header || '').trim().slice(0, 400);
    const x = {id: uid(), event: ev ? ev.id : '', deck: '', subject: p.subject, title: d.title ? String(d.title).slice(0, 200) : title, source: 'coach', coach: p.id,
      header: /^(probetest|practice test)/i.test(header) ? header : t('coach.practiceHead') + (header ? ' · ' + header : ''), topic: topic.trim().slice(0, 200),
      made: today(), minutes: Math.max(5, Math.min(240, Math.round(+d.minutes) || 45)), questions, tries: []};
    // Also as Markdown next to the profile: the test, and apart from it the marking scheme.
    const base = `${today()}_${safe(topic) || t('coach.test')}`;
    const qText = (q, i, withKey) => `**${i + 1}.** ${q.q} *(${q.points} ${t('coach.pts')})*` + (q.kind === 'choice' ? '\n' + q.options.map((o, j) => `   ${'ABCDEFGH'[j]}) ${o}`).join('\n') : '')
      + (withKey ? '\n\n> ' + (q.kind === 'choice' ? 'ABCDEFGH'[q.answer] + ') ' + q.options[q.answer] : q.answer).replace(/\n/g, '\n> ') + (q.explain ? `\n\n_${q.explain}_` : '') : '');
    const head = `# ${x.title}\n\n${x.header}\n\n${t('coach.mdMeta', {mins: x.minutes, max: questions.reduce((n, q) => n + q.points, 0)})}\n\n`;
    try {
      x.file = await invoke('files_write', {root: Files.root(), dir: practiceDir(p), name: base + '.md', text: head + questions.map((q, i) => qText(q, i, false)).join('\n\n') + '\n'});
      await invoke('files_write', {root: Files.root(), dir: practiceDir(p), name: base + '_' + t('coach.keyFile') + '.md', text: head + questions.map((q, i) => qText(q, i, true)).join('\n\n') + '\n'});
    } catch (e) { toast(String(e)); }
    change(() => { plan.tests = [...(plan.tests || []), x]; });
    store(c => { const q = c.profiles.find(y => y.id === p.id); if (q) q.practice = (q.practice || 0) + 1; });
    toast(t('pt.made', {n: questions.length}));
    PTest.open(x.id);
  }

  /* ==================== Marking a practice test like the teacher ==================== */
  async function correct(testId) {
    const x = (plan.tests || []).find(y => y.id === testId), cur = PTest.cur, p = x && profileOf(x.coach);
    if (!x || !p || !cur || cur.id !== testId || !cur.checked || !ready()) return;
    const s = subj(p.subject);
    const items = x.questions.map((q, i) => {
      const a = cur.answers[q.id];
      const mine = q.kind === 'choice' ? (a == null ? '—' : 'ABCDEFGH'[a] + ') ' + q.options[a]) : String(a || '—');
      const key = q.kind === 'choice' ? q.options.map((o, j) => `${'ABCDEFGH'[j]}) ${o}`).join(' / ') + ` — ${t('coach.right')}: ${'ABCDEFGH'[q.answer]}` : q.answer;
      return `${i + 1}. (${q.points} ${t('coach.pts')}) ${q.q}\n${t('coach.key')}: ${key}\n${t('coach.mine')}: ${mine}`;
    }).join('\n\n');
    const prompt = t('coach.correctTask', {teacher: p.teacher, subject: s ? s.name : '', path: profilePath(p), items, scale: t('grade.scale.' + gradeCfg().scale)});
    const title = t('coach.correctTitle', {teacher: p.teacher});
    toast(t('coach.working'));
    const pending = AI.ask({kind: 'coach:correct', title, dir: subjectDir(p), files: [profilePath(p)], prompt});
    PTest.redraw();
    const res = await pending;
    if (!res.ok) { PTest.redraw(); if (!res.stopped) toast(t('ai.failed')); return; }
    const y = parts(res.text), meta = AI.jsonOf(y.META || res.text) || {};
    const marks = {};
    (Array.isArray(meta.questions) ? meta.questions : []).forEach(m => {
      const q = x.questions[(+m.n || 0) - 1]; if (!q) return;
      const pts = num(m.points);
      marks[q.id] = {points: pts == null ? null : clamp(Math.round(pts * 2) / 2, 0, q.points), comment: String(m.comment || '').trim().slice(0, 1200)};
    });
    if (!Object.keys(marks).length) { PTest.redraw(); AI.show(title, res.text); toast(t('coach.badAnswer')); return; }
    const result = PTest.mark(testId, {marks, grade: String(meta.grade || '').slice(0, 20), remark: String(meta.remark || '').trim().slice(0, 1500), coach: y.COACH || ''});
    if (!result) return;
    const errors = (Array.isArray(meta.errors) ? meta.errors : []).map(String).join(', ');
    store(c => { c.log.push({id: uid(), profile: p.id, at: new Date().toISOString(), kind: 'practice', title: x.topic || x.title, points: result.points, max: result.max, grade: String(meta.grade || '').slice(0, 20), note: errors, text: y.COACH || ''}); const q = c.profiles.find(z => z.id === p.id); if (q) q.updated = today(); });
    logRow(p, [today(), t('coach.mode.practice'), x.topic || x.title, `${fmtNum(result.points)}/${result.max}${meta.grade ? ' (' + meta.grade + ')' : ''}`, errors, '']);
  }

  /* ==================== Answer training ==================== */
  let tr = null;   // {profile, goal, why, tasks: [{task, points, tries: [{answer, points, comment, missing, hint, model}]}], busy}
  function openTraining(id) {
    const p = profileOf(id); if (!p || !ready()) return;
    if (!tr || tr.profile !== id) tr = {profile: id, goal: '', why: '', tasks: [], busy: false, draft: ''};
    drawTraining();
  }
  function drawTraining() {
    const p = tr && profileOf(tr.profile); if (!p) return;
    const task = tr.tasks[tr.tasks.length - 1], last = task && task.tries[task.tries.length - 1], full = last && last.points != null && last.points >= task.points;
    let h;
    if (!task) {
      h = `<p class="meta" style="margin-top:0">${esc(t('coach.trIntro', {teacher: p.teacher}))}</p>
        <div class="ed-field"><label>${esc(t('coach.trGoal'))}</label><select id="coachGoal"><option value="">${esc(t('coach.trAuto'))}</option>${(p.goals || []).map(g => `<option${g === tr.goal ? ' selected' : ''}>${esc(g)}</option>`).join('')}<option value="*">${esc(t('coach.trOwn'))}</option></select></div>
        <div class="ed-field" id="coachGoalOwnBox" hidden><input class="field-in" id="coachGoalOwn" style="width:100%" placeholder="${esc(t('coach.trOwnPh'))}"></div>`;
    } else {
      h = `<div class="coach-goal"><b>${esc(tr.goal)}</b>${tr.why ? `<div class="meta">${esc(tr.why)}</div>` : ''}</div>
        <div class="pt-q"><div class="pt-head">${/^\s*\d/.test(task.task) ? '' : `<b>${tr.tasks.length}.</b>`}<span class="grow">${esc(task.task)}</span><span class="badge">${esc(t('pt.points', {n: task.points}))}</span></div>
        ${task.tries.map((r, i) => `<div class="coach-try${r.points >= task.points ? ' right' : r.points > 0 ? ' half' : ' wrong'}"><div class="meta">${esc(t('coach.trTry', {n: i + 1}))} · <b>${esc(fmtNum(r.points))} / ${task.points}</b></div>
          <div class="pt-mine">${esc(r.answer)}</div>${r.comment ? `<div class="pt-red">${esc(r.comment)}</div>` : ''}
          ${r.missing && r.points < task.points ? `<div class="meta"><b>${esc(t('coach.trMissing'))}</b> ${esc(r.missing)}</div>` : ''}${r.hint && r.points < task.points ? `<div class="meta"><b>${esc(t('coach.trHint'))}</b> ${esc(r.hint)}</div>` : ''}
          ${r.model ? `<div class="meta">${esc(t('coach.trModel'))}</div><div class="pt-ans">${esc(r.model)}</div>` : ''}</div>`).join('')}
        ${full ? `<div class="coach-full">${esc(t('coach.trFull'))}</div>` : `<textarea class="pt-in" id="coachAnswer" rows="5" placeholder="${esc(t(task.tries.length ? 'coach.trRework' : 'pt.openPh'))}">${esc(tr.draft || (last ? last.answer : ''))}</textarea>`}</div>`;
    }
    modal(t('coach.trTitle', {teacher: p.teacher}), `<div class="ptest coach-train">${h}${tr.busy ? `<p class="meta">${esc(t('coach.busy'))}</p>` : ''}</div>`);
    $('#modalFoot').hidden = false;
    const dis = tr.busy ? ' disabled' : '';
    $('#modalFoot').innerHTML = `${task ? `<button class="btn-sm" data-coach-tr-end${dis}>${esc(t('coach.trEnd'))}</button>` : ''}<span class="flex"></span>`
      + (!task ? `<button class="btn-sm primary" data-coach-tr-next${dis}>${esc(t('coach.trStart'))}</button>`
        : `${task.tries.length ? `<button class="btn-sm${full ? ' primary' : ''}" data-coach-tr-next${dis}>${esc(t('coach.trNext'))}</button>` : ''}${full ? '' : `<button class="btn-sm primary" data-coach-tr-send${dis}>${esc(t('coach.trSend'))}</button>`}`);
    const a = $('#coachAnswer'); if (a && !tr.busy) a.focus();
  }
  /* Asks Claude for the round; null when it failed or the round was ended or replaced meanwhile. */
  async function trAsk(prompt) {
    const round = tr, p = profileOf(round.profile);
    round.busy = true; drawTraining();
    const res = await AI.ask({kind: 'coach:train', title: t('coach.trTitle', {teacher: p.teacher}), dir: subjectDir(p), files: [profilePath(p)], prompt});
    round.busy = false;
    if (tr !== round) return null;
    const d = res.ok ? AI.jsonOf(res.text) : null;
    if (!d) { if (!res.stopped) toast(t(res.ok ? 'coach.badAnswer' : 'ai.failed')); drawTraining(); }
    return d;
  }
  async function trNext() {
    const p = profileOf(tr.profile), s = subj(p.subject);
    if (!tr.tasks.length) {
      const g = $('#coachGoal') ? $('#coachGoal').value : '';
      tr.goal = g === '*' ? ($('#coachGoalOwn') ? $('#coachGoalOwn').value.trim() : '') : g;
    }
    const prev = tr.tasks.map((x, i) => `${i + 1}. ${x.task} → ${fmtNum((x.tries[x.tries.length - 1] || {}).points)} / ${x.points}`).join('\n') || '—';
    const prompt = t('coach.trTask', {teacher: p.teacher, subject: s ? s.name : '', path: profilePath(p), dir: subjectDir(p), goal: tr.goal || t('coach.trGoalAuto'), prev})
      + '\n' + t('ai.formatJson', {f: '{"goal": "…", "why": "…", "task": "…", "points": 4}'});
    const d = await trAsk(prompt);
    if (!d) return;
    if (String(d.task || '').trim()) {
      tr.goal = String(d.goal || tr.goal || '').trim().slice(0, 240); tr.why = String(d.why || '').trim().slice(0, 400);
      tr.tasks.push({task: String(d.task).trim().slice(0, 3000), points: Math.max(1, Math.min(20, Math.round(+d.points) || 4)), tries: []});
      tr.draft = '';
    }
    drawTraining();
  }
  async function trSend() {
    const p = profileOf(tr.profile), s = subj(p.subject), task = tr.tasks[tr.tasks.length - 1];
    const answer = ($('#coachAnswer') ? $('#coachAnswer').value : '').trim();
    if (!task || !answer) { toast(t('coach.trEmpty')); return; }
    tr.draft = answer;
    const before = task.tries.map((r, i) => `${t('coach.trTry', {n: i + 1})}: ${r.answer}\n→ ${fmtNum(r.points)} / ${task.points}: ${r.comment} ${r.missing}`).join('\n\n') || '—';
    const prompt = t('coach.trMark', {teacher: p.teacher, subject: s ? s.name : '', path: profilePath(p), goal: tr.goal, task: task.task, points: task.points, n: task.tries.length + 1, answer, before})
      + '\n' + t('ai.formatJson', {f: '{"points": 2, "comment": "…", "missing": "…", "hint": "…", "model": ""}'});
    const d = await trAsk(prompt);
    if (!d) return;
    {
      const pts = num(d.points);
      task.tries.push({answer, points: pts == null ? 0 : clamp(Math.round(pts * 2) / 2, 0, task.points), comment: String(d.comment || '').trim().slice(0, 1200),
        missing: String(d.missing || '').trim().slice(0, 1200), hint: String(d.hint || '').trim().slice(0, 600), model: String(d.model || '').trim().slice(0, 3000)});
      tr.draft = '';
    }
    drawTraining();
  }
  function trEnd() {
    const p = profileOf(tr.profile), done = tr.tasks.filter(x => x.tries.length);
    if (p && done.length) {
      const full = done.filter(x => x.tries.some(r => r.points >= x.points)).length, tries = done.reduce((n, x) => n + x.tries.length, 0);
      const note = t('coach.trNote', {full, n: done.length, tries});
      store(c => { c.log.push({id: uid(), profile: p.id, at: new Date().toISOString(), kind: 'training', title: tr.goal, note}); const q = c.profiles.find(z => z.id === p.id); if (q) { q.trainings = (q.trainings || 0) + 1; q.updated = today(); } });
      logRow(p, [today(), t('coach.mode.training'), tr.goal, `${full}/${done.length}`, '', note]);
      toast(t('coach.trSaved'));
    }
    tr = null; closeModal();
  }

  /* ==================== The view ==================== */
  function view() {
    const busy = ['coach:analyse', 'coach:ptest', 'coach:correct', 'coach:train'].filter(k => AI.running(k));
    const list = profiles().slice().sort((a, b) => ((subj(a.subject) || {}).name || '').localeCompare((subj(b.subject) || {}).name || '') || a.teacher.localeCompare(b.teacher));
    const when = iso => iso ? fmtDate(iso.slice(0, 10), {day: 'numeric', month: 'short'}) : '';
    const icon = {test: '📄', practice: '📝', training: '🎯'};
    const card = p => {
      const s = subj(p.subject), log = logOf(p.id).slice(-4).reverse();
      return `<div class="pcard coach-card"><h2>${chip(s) || esc(t('ui.noSubject'))}<span class="grow">${esc(p.teacher)}</span><button class="btn-sm" data-coach-profile="${p.id}">${esc(t('coach.showProfile'))}</button></h2>
        <div class="meta">${esc(t('coach.counts', {tests: p.tests || 0, practice: p.practice || 0, trainings: p.trainings || 0}))}${p.updated ? ' · ' + esc(t('coach.updated', {date: when(p.updated)})) : ''}</div>
        ${(p.goals || []).length ? `<div class="group-h">${esc(t('coach.goals'))}</div>${p.goals.map(g => `<div class="row"><span class="grow">🎯 ${esc(g)}</span></div>`).join('')}` : ''}
        ${log.length ? `<div class="group-h">${esc(t('coach.recent'))}</div>${log.map(l => `<div class="row"${l.text ? ` data-coach-log="${l.id}" style="cursor:pointer"` : ''}><span>${icon[l.kind] || '•'}</span><span class="grow">${esc(l.title || t('coach.mode.' + l.kind))}</span>
          <span class="meta">${l.max ? esc(`${fmtNum(l.points)} / ${fmtNum(l.max)}`) : esc(l.note || '')}${l.grade ? ' · ' + esc(l.grade) : ''} · ${esc(when(l.at))}</span></div>`).join('')}` : ''}
        <p class="pick-btns"><button class="btn-sm primary" data-coach-ptest="${p.id}|">${esc(t('coach.ptest'))}</button><button class="btn-sm" data-coach-train="${p.id}">${esc(t('coach.train'))}</button>
          <button class="btn-sm" data-coach-add="${p.subject}|${esc(p.teacher)}">${esc(t('coach.addTest'))}</button></p></div>`;
    };
    return `<div class="view-title"><h1>${esc(t('view.coach'))}</h1><span class="sub">${esc(t('coach.hint'))}</span></div>
      <div class="quick"><button class="btn-sm primary" data-coach-add="|">${esc(t('coach.analyse'))}</button>
        ${busy.map(k => `<span class="badge warn">${esc(t('coach.running.' + k.split(':')[1]))}</span>`).join('')}</div>
      ${!invoke ? `<div class="files-note">${esc(t('ai.appOnly'))}</div>` : !Files.root() ? `<div class="files-note">${esc(t('coach.noRoot'))} <button class="btn-sm" data-act="viewFiles">${esc(t('a.viewFiles'))}</button></div>`
        : AI.blocker() ? `<div class="files-note">${esc(t(AI.blocker()))} <button class="btn-sm" data-ai-set>${esc(t('ai.settings'))}</button></div>` : ''}
      ${list.length ? `<div class="cards">${list.map(card).join('')}</div>` : `<div class="pcard"><div class="empty-s">${esc(t('coach.empty'))}</div><p class="meta">${esc(t('coach.emptyHint'))}</p></div>`}`;
  }

  /* ---- Events ---- */
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-coach-add],[data-coach-profile],[data-coach-reveal],[data-coach-forget],[data-coach-ptest],[data-coach-ptest-go],[data-coach-correct],[data-coach-train],[data-coach-tr-next],[data-coach-tr-send],[data-coach-tr-end],[data-coach-log],[data-cu-pick],[data-cu-rm],[data-cu-go],[data-cu-cancel]');
    if (!b || b.disabled) return;
    const d = b.dataset;
    if (d.coachAdd !== undefined) { const [s, tch] = d.coachAdd.split('|'); openAnalyse(s, tch); }
    else if (d.coachProfile) showProfile(d.coachProfile);
    else if (d.coachReveal) { const p = profileOf(d.coachReveal); if (p) invoke('files_reveal', {root: Files.root(), path: profilePath(p)}).catch(err => toast(String(err))); }
    else if (d.coachForget) forget(d.coachForget);
    else if (d.coachPtest !== undefined) { const [id, topic, ev] = d.coachPtest.split('|'); askTopic(id, topic || '', ev || ''); }
    else if (d.coachPtestGo) makeTest(d.coachPtestGo, ($('#coachTopicIn') || {}).value || '', ($('#coachExam') || {}).value || '');
    else if (d.coachCorrect) correct(d.coachCorrect);
    else if (d.coachTrain) openTraining(d.coachTrain);
    else if (d.coachTrNext !== undefined) trNext();
    else if (d.coachTrSend !== undefined) trSend();
    else if (d.coachTrEnd !== undefined) trEnd();
    else if (d.coachLog) { const l = (data().log || []).find(x => x.id === d.coachLog); if (l && l.kind === 'test') showResult(l); else if (l) AI.show(l.title || t('coach.mode.' + l.kind), l.text); }
    else if (d.cuPick !== undefined) invoke('ai_pick_uploads').then(paths => { if (up) { up.files.push(...paths); drawAnalyse(); } }).catch(err => toast(String(err)));
    else if (d.cuRm !== undefined) { if (up) { up.files.splice(+d.cuRm, 1); drawAnalyse(); } }
    else if (d.cuGo !== undefined) { if (up) analyse(); }
    else if (d.cuCancel !== undefined) { up = null; closeModal(); }
  });
  document.addEventListener('input', e => {
    const k = e.target.dataset && e.target.dataset.cu;
    if (k && up) up[k] = e.target.value;
    if (e.target.id === 'coachAnswer' && tr) tr.draft = e.target.value;
  });
  document.addEventListener('change', e => {
    const k = e.target.dataset && e.target.dataset.cu;
    if (k === 'subject' && up) { const s = subj(e.target.value); up.subject = e.target.value; if (s && s.teacher && !profiles().some(p => sameName(p.teacher, up.teacher))) up.teacher = s.teacher; drawAnalyse(); }
    if (k === 'teacher' && up) drawAnalyse();
    if (e.target.id === 'coachGoal') { const box = $('#coachGoalOwnBox'); if (box) { box.hidden = e.target.value !== '*'; if (!box.hidden) $('#coachGoalOwn').focus(); } }
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.id === 'coachTopicIn') { e.preventDefault(); const b = $('[data-coach-ptest-go]'); if (b && !b.disabled) b.click(); }
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && e.target.id === 'coachAnswer') { e.preventDefault(); const b = $('[data-coach-tr-send]'); if (b && !b.disabled) b.click(); }
  });
  // Photos and PDFs dropped onto (or pasted into) the "Analyse a test" dialog.
  const body = document.getElementById('modalBody');
  if (body) {
    body.addEventListener('dragover', e => { if ($('#coachUp') && invoke && [...(e.dataTransfer.items || [])].some(i => i.kind === 'file')) e.preventDefault(); });
    body.addEventListener('drop', e => { if (!$('#coachUp') || !invoke || !e.dataTransfer.files.length || !up) return; e.preventDefault(); e.stopPropagation(); addUploads(e.dataTransfer.files); });
    body.addEventListener('paste', e => { if (!$('#coachUp') || !invoke || !e.clipboardData || !up) return; const f = [...e.clipboardData.files]; if (f.length) { e.preventDefault(); addUploads(f); } });
  }

  return {view, profileFor, profileOf, openAnalyse, askTopic, correct, parts, addRow, md, get training() { return tr; }};
})();
