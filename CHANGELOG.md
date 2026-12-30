# Changelog

## 1.24.0 — 2026-12-30
- Knowunity design: **its own app icon with Pavi**, the new mascot of the Studio AI (a round blue glow ball with big eyes,
  a waving arm and a star on its antenna) on the lilac tile, with the app's letters as a white badge — in the Dock /
  taskbar; in the window Pavi peeks out of the big logo tile (applogo.js, the same in every app).
- The AI is called **Pavi** everywhere: "Send to Agent Studio" now asks for a task for Pavi (agentlink.js).
- The AI is called **Pavi** in all texts ("Ask Pavi", "Pavi is making the practice test …", the card "Pavi" on Today,
  settings "Pavi (AI)"); which engine answers (Claude or ChatGPT) stays in the settings.
- Calendar: **better repeating appointments** — repeat every day too, every n days / weeks / months / years, weekly
  on chosen weekdays (e.g. Mon and Thu), and the rule in words („Every 2 weeks on Mon, Thu · until …“). Click one date
  of a series to **delete only this one**, **delete from this one**, **change only this one** (taken out as a single
  appointment) or **change from this one** (a new series from that date); skipped dates are listed and can be restored.

## 1.23.0 — 2026-12-12
- New: **the layouts are now really built differently**, not just other corners: **Modern** has one bar for menu and
  options and the tools as a dock below the work area; **CLI** puts the menu as a status line at the bottom (like tmux)
  and starts the options bar with a prompt; **Focus** has one slim bar and the tool rail waits at the left edge until you
  point at it; **Mirrored** has the options bar below the work area; **Proton** shows the menus as a list in a sidebar on
  the left, with the big action button on top. **Custom** combines all of it (menu bar top / bottom / sidebar / pill, one
  or two bars, options bar top / bottom, tool rail left / right / bottom / floating, corners „Pill“). The previews in the
  layout picker show the new structure.
- New: **Knowunity** theme and layout, in the style of the Knowunity app: dark night blue with its lilac accent (dark
  letters on lilac), pill buttons standing on a ledge, the menus as a floating pill tab bar at the bottom, the work area
  and panels as big rounded cards, heavy headings. The app logo follows the theme.
- Changed: **Life Studio is no longer a separate app** — it lives on as the tab „Leben“ / Life in Plan Studio
  (since 1.22.0) with the same data. Studio Hub no longer lists Life Studio; an installed copy keeps working, but gets
  no more updates.

## 1.22.0 — 2026-12-12
- New: **Life Studio is now part of Plan Studio** — a third tab **„Leben“ / Life** next to School and Calendar (tab bar,
  View menu or Ctrl+3): today's calories, macros, meals, water, activity, weight and fasting; the food diary with
  built-in foods, Open Food Facts (name or barcode), own foods and recipes; training with sets, rest timer, records and
  muscle map; body (weight, measurements); Apple Health (export and Shortcuts bridge). Its views are in the tool rail,
  „+ Food“ in the title bar adds food, the gear opens its settings; theme, layout and language follow Plan Studio. The
  tab stays loaded, so a running workout, the rest timer and the fasting clock go on while you are in another tab.
- Your Life Studio data is used as it is (`<sync folder>/Life Studio/life.json`, else Life Studio's data folder) — no
  import needed, and the separate Life Studio app keeps working with the same data.

## 1.21.0 — 2026-12-12
- Changed: **Learn is one place** — flashcards, study plans, study help, test coach and files are now tabs of a single
  view "Learn" (one button in the rail, View menu or Ctrl+Shift+S; it opens the tab you used last). The tabs keep their
  shortcuts (Alt+7 flashcards, Ctrl+Shift+P study plans, Ctrl+Shift+L study help, Ctrl+Shift+T test coach, Alt+8 files).
- New: **Study plans** tab — every coming exam, test or presentation with its open study sessions (tick off or start the
  timer right there), minutes learned of the plan, topic progress and its decks; make or redo a plan with one click,
  start a deck for it, ask Claude for a plan or open the study plan settings. Minutes learned this week per subject on top.

## 1.20.0 — 2026-12-11
- New: **Study help** (rail, View menu or Ctrl+Shift+L) — the learning tools of a study app in one place:
  - **AI tutor**: ask anything for school, per subject and in a mode — explain, solve step by step, only hints (you find
    the answer yourself), explain it simply, or check my solution; your year (e.g. "Year 9") makes it explain at your
    level. Follow-up questions keep the conversation; every conversation is kept. An answer can be copied or saved as a
    file, a conversation turned into flashcards (a new deck of the subject).
  - **Homework help**: add photos, screenshots or a PDF of a task or worksheet (pick, paste or drop) and get it solved
    step by step — or only hints.
  - **Study sheets** on any topic (not only from a file): title, key terms, how things connect, an example, typical
    mistakes and check questions; kept in the app and as Markdown in `<subject>/Lernzettel/` of the school folder.
  - **Quiz on a topic**: a practice test (multiple choice and open questions with explanations, points and roughly the
    grade) without an exam; your quizzes are listed to take again.
  - **Flashcards on a topic**: a new deck that Claude fills.
  - **Check my text**: paste an essay, summary, analysis … — overall impression, roughly the grade, what's good, what to
    improve with better wording, mistakes as a table and the next step; ask more afterwards.
  - **Matching game**: a deck's cards as tiles, find the pairs against the clock (every miss costs a second, best time
    per deck; also right from a deck). The time counts as learned.
  - **Streak and daily goal**: days in a row with time learned (study timer, practising, tests, game), today's minutes
    against your daily goal and the last 7 days — also in Today.

## 1.19.0 — 2026-11-25
- Changed: **all AI tools need Agent Studio** — entries in your own words, study plan, flashcards, file tools, practice
  tests, vocabulary from images and the Test coach only work when Agent Studio is installed on this computer and you
  are signed in to Claude or Codex (ChatGPT) there. Settings → AI shows whether Agent Studio was found and who is signed
  in, opens Agent Studio to sign in and checks again when you come back. Plan Studio no longer signs in by itself.
- New: **ChatGPT (Codex)** as a second AI next to Claude (read-only sandbox, no web); when both are signed in you choose
  which one answers.
- New: **Test coach** (rail, View menu or Ctrl+Shift+T) — learns how each of your teachers sets and marks tests, and how
  you answer them. "Analyse a test": add photos, scans or a PDF of a marked test you got back (pick, drop or paste),
  choose subject and teacher, and Claude reads every page: how the teacher sets tests (format, command words, points,
  traps, phrasings) and marks them (partial points, deductions, strictness, symbols, margin comments, grade scale, what a
  full-marks answer looks like), your answer style and every mistake by kind, and 2–4 training goals. It is all kept as
  a teacher profile in your school folder, `<subject>/Test-Coach/<teacher>.md`, with a transcript of the test in
  `Tests/` and the originals in `Tests/Originale`; every further test is merged into the profile (evidence counted,
  mistakes added up, goals ticked off), the version before is kept as a hidden `.bak`.
- New: **practice tests in a teacher's style** — from the coach or right from an exam ("Practice test in the style of
  …"): Claude takes the profile, the teacher's real tests and your notes in the subject folder, sets part of the points
  on your training goals, and the test gets a header like the teacher's (always marked "practice test"). Saved in the
  app and as Markdown in `Test-Coach/Probetests/` (test and marking scheme apart).
- New: **"Mark like <teacher>"** after handing in such a test: the open tasks get the points the teacher would give, each
  task a margin comment in their tone, the test their grade and closing comment — plus a coach part with full-marks
  versions close to your own wording. The result is noted in the profile.
- New: **answer training** — one task at a time for a training goal (from the profile or your own): answer, get marked
  like the teacher with what is missing and a hint, rework until full marks; a model answer only from the third try.
  The round is noted in the profile.
- Fixed: with many open tabs the right panel / dock no longer gets pushed out of the window (layouts with the panels beside the work area, e.g. Focus, Proton, Custom).

## 1.18.0 — 2026-11-25
- New: **vocabulary from images** — in a deck's "Paste a list …" dialog, "Read from image …" picks one or more photos or
  screenshots (PNG, JPG, GIF, WebP) of a vocabulary list; you can also paste an image (Ctrl/⌘V) or drop it onto the
  dialog. Claude reads the words (front and back in the deck's languages, swapped if the columns are the other way
  round, several translations split by "; ") and puts them into the list to check and correct before "Add". For a
  flashcard deck it reads terms and explanations. If the dialog was closed meanwhile, the cards go straight into the deck.

## 1.17.0 — 2026-11-17
- New: theme **Proton** — dark violet-grey with a violet accent, and the app logo in the violet fade of the Proton apps (menu bar, start page, Dock / taskbar).
- New: layout **Proton** — one calm frame: menu, tool bar, rail and side panels share the frame color without lines, the panels sit on the left, the work area is a rounded sheet inside the frame; roomy, no status bar. Works with every theme.

## 1.16.0 — 2026-11-14
- New: a second tab **Calendar** next to **School** (above the view; View menu or Ctrl+1 / Ctrl+2) — just a calendar,
  without the school stuff. A month view (click a day to see everything on it, double-click or "+" to add an
  appointment, arrow keys move the day) and an agenda of the next 90 days. Own appointments with date (also over
  several days), time from – to, place, color, notes and repeat (every week, month or year — e.g. birthdays — until a
  date). Linked calendars show up there too, the school's exams and dates when "Show school dates" is on. Appointments
  also appear in Today ("My calendars") and in the next 7 days panel. Each tab remembers its last view.

## 1.15.0 — 2026-11-14
- New: the app logo follows the theme — the logo in the menu bar, the big tile on the start page and, while the app runs, the icon in the Dock (macOS) and the taskbar / window icon (Windows, Linux). CLI themes: black with the accent color and an edge in it; High contrast: black and white with a yellow edge; Graphite: gray with the logo in the app's color; GitHub and Sand: a light card; GitHub Dark, Midnight and Dusk: tinted with the theme; Light and Rosé: the light tile. Dark keeps the usual icon.

## 1.14.0 — 2026-11-10
- New: **practice tests** for an exam, test or presentation (details → "Practice tests") and for a deck. Claude makes one
  like a teacher would set it — from the exam's topics, notes and cards and your files in the school folder — with
  multiple-choice and open questions, points and model answers; "Practice test from cards" makes one right away from the
  cards (picking and typing, works without Claude). Hand it in and see the points, the percent and roughly the grade in
  your school's scale; open questions you mark yourself against the model answer. Every try is kept, the time counts as learned.
- Fix: the study timer no longer always runs 25 minutes. A work phase is now as long as what is left of the session
  (a 30-minute session is one 30-minute phase); longer sessions are split into phases of the set work time with breaks.
- Fix: vocabulary with several translations — after typing one of them, all translations of the word are shown now
  (also the part in brackets). A word entered as several cards ("bank" → "Bank", "bank" → "Ufer") accepts and shows
  every translation, in typing and in picking one of four (no other right translation is offered as a wrong answer).

## 1.13.0 — 2026-11-05
- New: four more CLI themes with other accent colors — CLI Amber, CLI Cyan, CLI Magenta and CLI White (black, monospace, square, like CLI (Terminal), just not green). Choose them like the other themes (Settings → Appearance or Settings menu → Theme).

## 1.12.0 — 2026-11-05
- New: six themes — Midnight (navy, blue), Dusk (plum, violet), Graphite (neutral gray, orange), High contrast (black, white, yellow — easy to read), Sand (warm beige, terracotta) and Rosé (soft pink, raspberry).
- New: two layouts — **Focus** (roomy, no status bar, bars and panels without lines, the tool rail fades until you point at it) and **Mirrored** (panels on the left, tool rail on the right). Choose them in Settings → Appearance (the themes also in the Settings menu).

## 1.11.0 — 2026-11-05
- New: CLI theme and CLI layout. Theme "CLI (Terminal)": black, phosphor green, monospace, square corners. Layout "CLI": monospace font, compact, square and flat (no shadows) — goes with every theme. Choose them in Settings → Appearance (the theme also in the Settings menu). The layout "Custom" also gets the new option Font → Monospace.

## 1.10.0 — 2026-11-05
- New: own theme and layout for this app. Settings → Appearance → "Only for this app": the theme and layout you choose here stay with Plan Studio; "Like Studio Hub" (default) keeps it looking like all Studio apps. Also settable in Studio Hub 1.13 → Theme per app.

## 1.9.0 — 2026-11-05
- New: **Files** (Alt+8) — your school folder (by default the work folder of Studio Hub): browse, search, new folder,
  one folder per subject with one click, add files (copied in), rename, move (drag onto a folder or the path), into the
  system's trash and back, open with the usual program, show in Finder / Explorer, a preview of text and Markdown files.
  A file gets a subject (or takes it from its folder) and can be attached to homework or a date — they show it in their details.
- New: **Claude for school, right in Plan Studio** (before through Agent Studio): Today's "AI assistant" turns homework
  and dates in your own words into entries and suggests a study plan; decks get flashcards from Claude directly; for a
  file or a folder: study sheet and quiz (as a new Markdown file next to it), flashcards (a new deck), summary and
  explanation. Claude only reads (the file or folder asked about), changes nothing and has no internet; Plan Studio makes
  the new files itself, never over an existing one. Settings → AI (Claude): find Claude Code, sign in, model.

## 1.8.1 — 2026-11-03
- Fix (macOS): the app no longer asks again and again for access to your Documents folder (or Desktop, Downloads). The app is now signed as a whole, so macOS can remember your answer. After an update, macOS may ask once more.

## 1.8.0 — 2026-11-03
- New: MCP server. Started with `--mcp`, Plan Studio opens no window and lets Claude, ChatGPT and other MCP clients use it: `plan_read`, `plan_add_task`, `plan_add_event`. It uses the plan the app uses and saves like the app: an open Plan Studio notices the change. Only the app sets up a plan, so open it once first. Setup: see README → MCP.

## 1.7.0 — 2026-10-30
- New: Layouts, next to the themes (Settings → Appearance; shared by all Studio apps, any layout goes with any theme). **Adobe** is the look so far; **Modern** has rounded, floating panels and more room; **Custom** is yours: panels and tool rail left or right, density, corners, floating panels, status bar.

## 1.6.0 — 2026-10-30
- New: substitutions for a single date. Click a lesson in the week and set "Substitution on …" to a substitute teacher
  (same subject, another teacher) or a substitute subject (another subject takes place), each with the substitute's name
  if known. The week, Today and the calendar export show it; a substitute subject counts as that day's lesson (colour,
  next-lesson due dates, exam marks), the room stays the planned one. Other weeks don't change.

## 1.5.0 — 2026-10-29
- Week view: exams, tests, presentations, deadlines and other dates now show in the week, in a "Dates" row above the
  periods (with the events of linked calendars), each day with a "+" for a new date on that day. An exam with a time
  is also marked in the period it starts in, one without a time in the first lesson of its subject that day. Dates on
  days without a column (the weekend) are listed below the timetable. Click a date to edit it on the right.

## 1.4.1 — 2026-10-28
- Learn, type the answer: when an answer is marked "Almost" (one typo), "Didn't know it after all" (or 1) counts the
  card as not known instead — it goes back to box 1 and comes again later in the round, like a wrong answer.

## 1.4.0 — 2026-10-28
- New: search all card decks at once (Learn, or Plan → Search flashcards, Ctrl+F). Finds cards by front or back and
  decks by name, subject or folder — case, accents and umlaut spelling (ä = ae, ß = ss) don't matter, every word typed
  has to be found. Each hit shows its deck and folder and how well you know it; clicking it (or Enter for the first)
  opens the deck with the card marked, "Back to the search" returns to the results. "Practise these N" asks the cards
  found in one round (like "Practise all"). Esc empties the search.

## 1.3.0 — 2026-10-28
- New: folders for card decks (Learn). "New folder" makes one in the folder you're in; folders can hold subfolders
  ("English/Unit 3"). The path at the top opens each level; a folder card shows its decks, cards and due cards. Drag a
  deck onto a folder (or onto a part of the path) to move it, or set the folder in the deck's details. Right-click a
  folder to learn, rename or remove it — removing keeps the decks, they move up a level. New decks land in the open
  folder.
- New: learn a whole folder at once — "Learn folder" asks the due cards of all decks in it and its subfolders (at most
  40 a round); the minutes count for each deck's subject and exam.
- New: study reminders (Settings → Study plan → Study reminder, on by default at 17:00). Once a day a notification says
  how many flashcards are due and in which decks, and — a few days before (adjustable) — which decks for an exam aren't
  known yet. Started later in the day, the app reminds you right away; "Remind me later" in Today asks again in an hour.
  Single decks can be left out ("Remind me of this deck" in their details); "Test the reminder now" shows one. The
  reminder needs Plan Studio to be running (minimised is fine).

## 1.2.0 — 2026-10-27
- New: Learn (Alt+7, Plan → New card deck Ctrl+L) — flashcards and vocabulary in decks, each with a subject and, if you
  like, the exam it is for. Add cards with front and back (Enter moves on), edit them right in the list, paste a whole
  list (one card per line, split by a tab, " = ", " - ", ";" or ":") or save a deck as text.
- Three ways to practise: turn over (Space, then 1 / 2), type the answer (Enter checks; case, punctuation, parts in
  brackets, "to" before verbs and ä/ae, ß/ss don't matter, one typo in a longer word counts; "I was right" if it was)
  and pick one of four (1–4). Direction front → back, back → front or mixed.
- Leitner boxes: a card you knew comes back after 1, 2, 4, 8, 16 days, one you didn't goes back to box 1 and comes
  again in the same round. "Learn due cards" (at most 40 a round) or "Practise all" (leaves progress alone); at the
  end, practise the ones you missed. A round is one undo step.
- Due cards show in Today ("Cards to review"); the minutes practised count as learned for the subject (and the exam).
  An exam's details list its decks and make a new one for it.
- Let Claude make cards (needs Agent Studio): from the deck's topic, the exam's topics and notes, or your notes in the
  work folder; "Take N cards" on the card at the bottom right adds them (without duplicates).

## 1.1.0 — 2026-10-24
- New: Agent Studio card in Today (when Agent Studio is used on this computer): what needs you, what runs and what
  Claude did for you today, with a button to open Agent Studio.
- New: enter homework and dates in your own words ("Maths p. 34 by Thursday") in that card — Claude works out subject
  and date and sends entries back; "Enter" on the card at the bottom right takes them over (undo works as usual).
- New: Suggest a study plan — for the exams, tests and talks of the next 6 weeks, with topics from your notes in the
  work folder (Studio Hub's settings). Needs Agent Studio 0.8 or later.

## 1.0.1 — 2026-10-24
- New app icon: the tile now fades from dark at the top left to lighter at the bottom right, like the other Studio apps.

## 1.0.0 — 2026-10-24
- First stable version — no longer Pre-Alpha. Plans made with any earlier version (back to 0.1.0) open unchanged;
  backups and imports keep everything.
- What it does: Today, a timetable that can change (terms, alternating weeks by pattern or by the holidays, blocked slots,
  courses with their own times, rooms per day), homework, exams and dates, elective areas chosen per week, grades with
  weights, a study planner with timer, linked calendars, the plan in your own calendar (iCloud / subscription), and the
  plan shared by two computers through a sync folder — offline, without an account, in German and English.

## 0.9.0 — 2026-10-24
- Studio Sync: with a sync folder chosen in Studio Hub (e.g. in iCloud Drive, OneDrive, Dropbox or on a USB stick), the plan
  — timetable, homework, grades, electives, study plans — is kept there, so two computers share it. The first computer
  brings its plan there; on the second one the plan from the sync folder is used and its own earlier plan is kept as a copy.
- Changes made on the other computer are loaded when you come back to the window (or within 20 seconds). If both changed
  the plan at the same time, the other version is kept as plan-conflict-….json in the sync folder. Settings → General
  shows where your plan is.

## 0.8.0 — 2026-10-24
- New: study planner. Exams, tests and presentations get topics to tick off (with progress) and "Make study plan": the
  study time (set per type, or per exam) is spread over the days before it in sessions — at most so many minutes a day,
  other exams included — each after school (after the last lesson of the day). "Spread again" keeps what is done.
- "Study today" in Today, sessions in the next-7-days panel, and a study timer (25 / 5 minutes, adjustable): finished
  study phases count for the session and the subject, shown as "Learned this week" per subject.
- Study sessions can go into your calendar (subscription, iCloud, calendar file). Settings → Study.

## 0.7.7 — 2026-10-24
- Dates and homework in the narrow cards of Today and in the next-7-days panel are easier to read: the title on its own
  line (wrapping instead of being cut off), with "in 4 days" next to it, and type · subject · date small below. Nothing
  sticks out of the card any more.

## 0.7.6 — 2026-10-24
- Grades can be switched off per subject ("No grades in this subject" in the subject's details), e.g. for clubs or
  electives: the subject leaves the grade view, the overall average and the calculator; grades entered before are kept.

## 0.7.5 — 2026-10-24
- A course with its own times stretches over every period it reaches into (e.g. until 16:15 over two periods) as one
  block, when those periods are free that day; otherwise they show "↳ name".
- Fixed: a course with only its own end time (starting with its period) didn't show in the following periods.
- The gaps between periods in the timetable follow the length of the break (5 minutes thin, lunch wider, an evening gap
  wide).

## 0.7.4 — 2026-10-24
- Grades: tendencies can be switched off (Settings → Grades → "No tendencies"); then only whole grades and decimals like
  2.5 count, and "2−" is not taken as a grade.
- Room per weekday: subjects and offers of elective areas can have a different room on each weekday (e.g. Monday 209,
  Friday 106) — used wherever they take place that day, also when chosen anew each week. A room change for a single day
  still comes first.

## 0.7.3 — 2026-10-24
- Week types can follow the holidays instead of a pattern (Settings → School year → Alternating weeks): the school week
  right before and the one right after holidays get their own type (e.g. A), all other weeks another (B). Based on the
  holidays entered there; single weeks can still be changed by hand in the timetable.

## 0.7.2 — 2026-10-23
- Rooms per day: a lesson's room can change for a single day ("Room only on Mon, 26 Oct") — shown highlighted as a room
  change in the timetable and Today, and used in the calendar. The slot's own room is now "Room (every week)", with the
  subject's room as the default; a weekly elective choice shows the room of the chosen offer.
- Class sessions (e.g. workshops at changing times) have a room, shown in the timetable and Today.

## 0.7.1 — 2026-10-23
- Normal timetable slots offer only normal subjects; offers of elective areas appear only in elective slots.
- Blocked slots: Settings → Timetable has a grid of days × periods — click a slot to block it (no lessons there), e.g.
  Saturday afternoon. It replaces "Length of each day"; days shortened before are taken over.
- Courses with their own times move to the period they start in, and show in every further period they reach into
  ("↳ name", a click goes to the course).
- The catalog paste in Settings → Elective areas is gone (offers are added in Subjects).

## 0.7.0 — 2026-10-23
- New: grade tracker (view "Grades", Alt+6, Plan → New Grade Ctrl+G). Grades per subject in your school's system —
  1–6 with tendencies (2+ / 2−; how much they count is set in Settings → Grades), 0–15 points or percent. Categories with
  weights (e.g. written 50 %, oral 50 %), different per subject if needed; single grades can count ½×, 2× or 3×; an empty
  grade (exam not back yet) is kept but not counted. Weighted average per subject and overall, filter by term, and
  "Which grade do I need?" for the average you want. Exams, tests and presentations have "Enter grade".

## 0.6.0 — 2026-10-23
- Voluntary elective areas: an area can be "voluntary (choosing nothing is fine)" — in the slot panel or under Settings →
  Elective areas. Unchosen slots then stay quiet ("voluntary" instead of "choose …"), get no reminder in Today and are
  not listed as lessons.
- Your own week pattern: alternating weeks follow the pattern you type, e.g. A, B or A, A, B (Settings → School year;
  "This week is" picks the place in the pattern). Single weeks can be set by hand in the timetable (the week type next to
  the dates) without moving the weeks after them; "Back to the pattern" removes those changes.
- Fixed: the "New choice every week / Same for all weeks" switch changed the look of the app's other segmented buttons.

## 0.5.0 — 2026-10-23
- New: the plan in your own calendar (Settings → In my calendar), kept up to date after every change:
  - **iCloud calendar** — Plan Studio writes its entries into a calendar "Plan Studio" in your iCloud account, so they
    show in Apple Calendar on the Mac, iPhone and iPad. Sign in with your Apple ID and an app-specific password (kept on
    this computer only); only changed entries are uploaded, removed ones are deleted there too.
  - **Subscription on this computer** — without an account: Apple Calendar, Outlook or Thunderbird subscribe to
    webcal://127.0.0.1:…/plan.ics (with a secret in the address) and refresh by themselves while Plan Studio runs.
- What goes in (dates always; homework and the timetable of the next weeks if you like) is chosen on the same page and
  also applies to the calendar file.

## 0.4.2 — 2026-10-23
- Fixed: elective slots could not be chosen anew each week — the same choice showed in every week. Slots of an elective
  area are now chosen per week by default; a choice for all weeks only counts when it is set as one ("Same every week"),
  so an older choice no longer fills every week. Each slot has a switch "New choice every week / Same for all weeks"
  right in the panel (for areas chosen once, e.g. per quarter).

## 0.4.1 — 2026-10-16
- The calendar export can contain the timetable of the next 2–20 weeks (Settings → General → Calendar): every lesson with
  its time, room and teacher — holidays, alternating weeks, cancelled days and your elective choices included — so the
  timetable also shows on your phone.

## 0.4.0 — 2026-10-15
- Elective areas can be chosen anew every week (Settings → Elective areas): each date of a slot gets its own choice from
  the catalog, or "Not taking part / excused"; "Same every week" keeps a choice for offers with regular attendance.
- Offers get a category (e.g. Languages, Sports), can be limited to one week type and to the slots they are given in; the
  catalog of a slot shows only what is offered there, grouped by category.
- Per area: a deadline (e.g. 1 pm on the day) and a weekly rule ("at least 1 from Languages", optionally only in B weeks).
  Today shows open choices and missing rules in a new "Choices" card; the timetable shows them for the week.
- Paste a whole catalog at once: one line per offer ("name; category; room; teacher; week type"), also from a spreadsheet.
- School year (new settings page): terms, holidays and days off (no lessons), alternating weeks (A/B or any names; holiday
  weeks can be left out of the count; click the week badge in the timetable to correct it).
- Lessons: cancelled on a single day, own times inside the period (e.g. a shorter session), only in one week type. Periods can
  be named (e.g. "Double period").

## 0.3.0 — 2026-10-15
- Terms (Settings → Timetable → Terms): half-years, quarters or blocks with dates. A course in the timetable can apply in
  some terms only, and one slot can hold different courses for different terms (e.g. electives chosen anew each quarter).
- Elective areas: subjects get an area (e.g. "Electives", "Clubs"); subjects of one area form a catalog. A timetable slot
  can be an elective slot of that area ("choose …"); the catalog is offered first when you pick its course.
- Shorter days: each day can end after a given period (e.g. only mornings on Saturday); the rest is greyed out.
- Class sessions at changing times: the new date type "Class" with time and duration shows in the timetable of its week
  (in the periods it overlaps) and in Today's lessons; "Copy to next week" repeats it quickly.
- The timetable can be browsed week by week (calendar week, dates, current term).

## 0.2.1 — 2026-10-15
- Linked calendars: Apple / iCloud calendars load now (they are sent compressed), and repeating events like "last Sunday
  in October" or "second Sunday in May" land on the right day (BYDAY positions, BYMONTH, BYMONTHDAY).

## 0.2.0 — 2026-10-15
- Link calendars from Google, Apple / iCloud, Outlook and others (Settings → Calendars, or Plan → Linked Calendars…): paste
  the calendar's subscription address (https:// or webcal://). Its events appear in a new "My calendars" card in Today and in
  the next-7-days panel, in the calendar's colour; repeating events, all-day events and time zones are handled.
- Calendars refresh at start, every 30 minutes and with F5; the last state stays available offline. Each calendar can be
  switched off, recoloured or removed. The links are secret, so they stay on this computer and are left out of backups.

## 0.1.1 — 2026-10-15
- App icon with a picture of what the app does, like Slides and Plan Studio; the window and taskbar icon is now the same picture.

## 0.1.0 — 2026-10-15
- First version: Today, Timetable, Homework, Exams & dates, Subjects; next-7-days panel; calendar export (.ics),
  backup / import, print; undo; German and English; the Studio chrome (themes, settings, shortcuts, auto-hide bars).
- Shared with all Studio apps (shared.rs / shared.js): theme and language follow the other apps and Studio Hub (also when you switch windows), and file dialogs open in the work folder chosen in Studio Hub.
