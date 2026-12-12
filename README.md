# Plan Studio (Rust / Tauri)

> **Status: stable (1.0)** — plans made with any earlier version open unchanged.

School planner of the Studio family — timetable, homework, exams and deadlines. Works offline, no account.
The native shell is Rust ([Tauri 2](https://tauri.app)); the UI is plain HTML/JS in `ui/`, with the same chrome
and controls as the other Studio apps.

## Features (0.1.0)
- **Today**: today's lessons (the running period highlighted), homework due soon or overdue, next exams with a countdown
- **Timetable**: Monday–Friday or –Saturday, periods with start and end times (breaks show as gaps), click a period and
  pick a subject; arrow keys move, Delete clears; room per lesson
- **Homework**: quick entry; the due date is the next lesson of that subject; grouped into overdue, today, tomorrow,
  this week, later; tick off when done
- **Exams & dates**: exam, test, presentation, deadline, other — by month with a countdown
- **Subjects**: name, short name, color, teacher, usual room (common school subjects to start with, German or English)
- Next-7-days panel, undo/redo, print, **calendar export (.ics)** for Outlook / Google / Apple — dates, homework and, if you like, the timetable of the next weeks, backup and import (.plan)
- **Flexible timetables:** terms (half-years, quarters, blocks) with courses that apply only in some of them; elective
  areas whose subjects form a catalog to choose a slot from; shorter days (e.g. only mornings on Saturday); class sessions at
  changing times that show in the timetable and in Today; browse the timetable week by week — with the week's exams, tests and other dates (and linked calendar events) above it and marked in their lesson
- **School year:** holidays and days off, alternating weeks (A/B, with holiday weeks left out of the count), single
  cancelled lessons, substitutions on a single date (another teacher or another subject), own times for a course inside its period, a name for the periods (e.g. "double period")
- **Elective areas:** chosen once or anew every week (each date on its own, "not taking part" too), offers with category,
  week type and the slots they are given in, a deadline and weekly rules ("at least 1 from Languages"); Today reminds you
  of open choices
- **Learn** (one place in the rail, Ctrl+Shift+S): flashcards, study plans, study help, test coach and files as tabs of
  one view; the study plans tab shows every coming exam, test or presentation with its plan, progress and decks
- **Study planner:** topics to tick off per exam, test or presentation, a study plan spread over the days before it
  (minutes per day, other exams included, after school), "Study today" with a study timer and minutes learned per subject
- **Learn:** flashcards and vocabulary in decks (per subject, and for an exam if you like): type them in, paste a list
  (from Excel, Quizlet, a vocabulary list), read them from a photo or screenshot (Claude) or let Claude make them. Practise by turning over, typing
  the answer (small typos and umlaut spellings count) or picking one of four, in either direction; the Leitner system
  brings back what you didn't know soon and what you know rarely. Due cards show in Today, the minutes practised count
  as learned for the subject. Decks go into folders and subfolders (drag a deck onto a folder; learn a whole folder at
  once), and a daily study reminder (a notification at a time you choose, also for decks of an exam coming up).
  Search all decks at once (Ctrl+F): front, back, deck and folder names; open a hit in its deck or practise the hits
- **Practice tests:** for an exam (made by Claude from its topics, notes, cards and your files) or from the cards of a deck
  (without Claude): multiple choice, answers to type and open questions with model answers; points, percent and roughly
  the grade, every try kept
- **Test coach** (Ctrl+Shift+T): analyse marked tests you got back (photos, scans or PDF) — how each teacher sets and
  marks tests, your answer style and mistakes by kind, training goals — kept as a teacher profile in the school folder
  (`<subject>/Test-Coach/<teacher>.md`, transcripts and originals in `Tests/`); practice tests in exactly that teacher's
  style, marked the way the teacher would (points, margin comments, grade) plus coaching, and answer training one task
  at a time until full marks (Claude)
- **Study help** (Ctrl+Shift+L): an AI tutor for every subject (explain, step by step, only hints, simply, check my
  solution — with photos or PDFs of a task as homework help), study sheets, quizzes and flashcards on any topic, feedback
  on your texts (roughly the grade, mistakes, better wording), a matching game for decks, a study streak and a daily goal
- **Grades:** grades per subject in your school's system (1–6 with tendencies, 0–15 points or percent), categories with
  weights (also per subject), grades that count more or less, weighted averages per subject and overall, filter by term,
  "Which grade do I need?" and "Enter grade" right from an exam
- **In your own calendar:** the plan's dates (and, if you like, homework and the timetable of the next weeks) in a
  calendar "Plan Studio" in your iCloud account (CalDAV, also on iPhone / iPad; Apple ID + app-specific password, kept on
  this computer only), and / or as a subscription for calendar apps on this computer (webcal://127.0.0.1…, no account) —
  both kept up to date after every change
- **Linked calendars:** paste the subscription address of a Google, Apple / iCloud or Outlook calendar (https:// or webcal://);
  its events show in Today and in the next 7 days, refresh every 30 minutes and stay available offline (read-only)
- **Files** (Alt+8): your school folder (by default Studio Hub's work folder) — browse, search, new folder, one folder
  per subject, add files (copied in), rename, move by dragging, into the system's trash and back, open, show in Finder /
  Explorer, preview of text files; give a file a subject and attach it to homework or a date
- **AI for school** (Claude or ChatGPT via Codex, with your own sign-in, Settings → AI): homework and dates in your own
  words, a study plan for the next exams, flashcards for a deck, and for a file or folder a study sheet, a quiz,
  flashcards, a summary or an explanation. **Every AI tool needs Agent Studio installed on this computer and a sign-in
  to Claude or Codex there**; without it the tools stay off and Settings → AI says what is missing. The AI only reads and
  has no internet; new files are made by Plan Studio, never over an existing one
- 4 app themes, settings dialog, customizable shortcuts, auto-hide bars, German/English
- **Tab „Leben“ / Life** (Ctrl+3; formerly the app Life Studio) — next to School and Calendar: nutrition, training and
  body. Today (calories left, macros, meals, water, activity, weight, fasting), food diary (built-in foods, Open Food
  Facts by name or barcode, own foods, recipes), training (workouts with sets, rest timer, records, muscle map), body
  (weight chart, measurements) and Apple Health (the export of the iPhone and the Shortcuts bridge). The rail shows its
  views (Alt+1 … 5 inside the tab), „+ Food“ adds food, the gear opens its settings. It runs in `ui/life/` (a frame that
  stays loaded, so a running workout or the rest timer go on in the other tabs); Rust: `src/life.rs`, `food.rs`,
  `health.rs`, `life_store.rs`. Its data stays Life Studio's own file — `<sync folder>/Life Studio/life.json`, else
  Life Studio's data folder (`com.studiofamily.lifestudio`) — so nothing is lost and the separate Life Studio still works

The plan is saved in the app's data folder (`plan.json`, the previous version as `plan.bak`); a `plan.json` next to the
program is used instead (portable, e.g. on a USB stick).

## MCP
Plan Studio is also an MCP server, so Claude (Desktop or Code), ChatGPT and other MCP clients can use what it can do:
started with `--mcp`, the program opens no window and speaks MCP on stdin / stdout until the client closes it.

- `plan_read` — Reads the plan: subjects, periods, lessons (timetable; day 0 is the first school day), tasks (homework) and events (exams, tests, deadlines …).
- `plan_add_task` — Adds homework to the plan.
- `plan_add_event` — Adds a date to the plan (exam, test, talk, deadline, class or other).

It uses the plan the app uses and saves like the app: an open Plan Studio notices the change. Only the app sets up a plan, so open it once first. Files are given as full paths.

Claude Code: `claude mcp add plan-studio -- "/Applications/Plan Studio.app/Contents/MacOS/plan-studio" --mcp`.
Claude Desktop (`claude_desktop_config.json`):
```json
{
  "mcpServers": {
    "plan-studio": {
      "command": "/Applications/Plan Studio.app/Contents/MacOS/plan-studio",
      "args": [
        "--mcp"
      ]
    }
  }
}
```
The program is `/Applications/Plan Studio.app/Contents/MacOS/plan-studio` on macOS, `plan-studio.exe` in the install folder on
Windows, and `plan-studio` (or the AppImage) on Linux.

## Layout
```
ui/                 index.html, app.js; files.js — Files; ai.js — Claude for school; ptest.js — practice tests; coach.js — Test coach; native.js, autohide.js, shortcuts.js (the same in every Studio app)
src-tauri/src/      main.rs — saving, import / export, dialogs, print; files.rs — the school folder (and the Test coach profiles); ai.rs — Claude for school; ics.rs — the calendar file; ical.rs — reading linked calendars
src-tauri/i18n/     en.json, de.json — all texts
```

## Build
Install Rust and Node, then `npx @tauri-apps/cli@2 icon app-icon.png` once and `npx @tauri-apps/cli@2 dev`.
Release builds for Windows / macOS / Linux come from GitHub Actions when you push a tag like `v0.1.0`.
The UI also runs in a normal browser (serve the repository root, open `/ui/index.html`); the plan is then kept in the browser.
