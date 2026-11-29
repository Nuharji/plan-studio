//! Plan Studio's own AI for school: Claude (Claude Code, `claude -p`) or ChatGPT (OpenAI's Codex, `codex exec`) — with
//! the person's own sign-in — turns homework in your own words into entries, makes a study plan, flashcards, a study
//! sheet, a quiz or explains a file. The AI tools need Agent Studio on this computer and a sign-in to Claude or Codex
//! there (both CLIs keep their sign-in themselves, so it is the same as Agent Studio's). The AI may only read here — the
//! files of the school folder and nothing else — and has no internet; what comes back is taken over by the app itself
//! (entries, cards, a new Markdown file). No key or password is stored.

use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager};

static RUNNING: Mutex<Option<HashMap<String, u32>>> = Mutex::new(None);

fn command(program: impl AsRef<std::ffi::OsStr>) -> Command {
    #[allow(unused_mut)]
    let mut c = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000);
    }
    c
}

fn home() -> PathBuf { std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from).unwrap_or_default() }

fn on_path(name: &str) -> Option<PathBuf> {
    let found = if cfg!(windows) {
        command("where").arg(name).output().ok()
    } else {
        let sh = std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".into());
        command(sh).args(["-lc", &format!("command -v {name}")]).output().ok()
    }?;
    String::from_utf8_lossy(&found.stdout).lines().map(str::trim).map(PathBuf::from).find(|p| p.is_file())
}

/// Where `claude` is: the path set in the settings, else the usual places (installer, npm, Homebrew, the Claude
/// desktop app's own copy), else what the login shell finds. The same search as in Agent Studio.
pub fn find_claude(own: &str) -> Option<PathBuf> {
    if !own.trim().is_empty() { return Some(PathBuf::from(own.trim())).filter(|p| p.is_file()); }
    let home = home();
    let mut c: Vec<PathBuf> = Vec::new();
    if cfg!(windows) {
        c.push(home.join(".local").join("bin").join("claude.exe"));
        if let Some(a) = std::env::var_os("APPDATA") { c.push(PathBuf::from(a).join("npm").join("claude.cmd")); }
    } else {
        c.extend([home.join(".local/bin/claude"), home.join(".claude/local/claude"), "/opt/homebrew/bin/claude".into(), "/usr/local/bin/claude".into(),
            home.join(".npm-global/bin/claude"), home.join(".bun/bin/claude")]);
    }
    if let Some(p) = c.into_iter().find(|p| p.is_file()) { return Some(p); }
    #[cfg(target_os = "macos")]
    if let Some(p) = desktop_copy(&home.join("Library/Application Support/Claude/claude-code")) { return Some(p); }
    on_path("claude")
}

#[cfg(target_os = "macos")]
fn desktop_copy(dir: &Path) -> Option<PathBuf> {
    let ver = |s: &str| s.split('.').map(|x| x.parse::<u32>().unwrap_or(0)).collect::<Vec<_>>();
    let mut vs: Vec<PathBuf> = std::fs::read_dir(dir).ok()?.flatten().map(|e| e.path()).filter(|p| p.is_dir()).collect();
    vs.sort_by_key(|p| ver(&p.file_name().unwrap_or_default().to_string_lossy()));
    vs.iter().rev().find_map(|v| std::fs::read_dir(v).ok()?.flatten().map(|e| e.path().join("claude.app/Contents/MacOS/claude")).find(|p| p.is_file()))
}

/// Where `codex` (OpenAI's Codex CLI, for ChatGPT) is: the usual places (npm, Homebrew, the Codex app), else what the
/// login shell finds. The same search as in Agent Studio.
pub fn find_codex() -> Option<PathBuf> {
    let home = home();
    let mut c: Vec<PathBuf> = Vec::new();
    if cfg!(windows) {
        if let Some(a) = std::env::var_os("APPDATA") { c.push(PathBuf::from(a).join("npm").join("codex.cmd")); }
    } else {
        c.extend([home.join(".local/bin/codex"), "/opt/homebrew/bin/codex".into(), "/usr/local/bin/codex".into(), home.join(".npm-global/bin/codex"),
            home.join(".bun/bin/codex"), "/Applications/Codex.app/Contents/Resources/codex".into()]);
    }
    c.into_iter().find(|p| p.is_file()).or_else(|| on_path("codex"))
}

/// Where Agent Studio is installed: where it says it is (its status.json for the other Studio apps), else the usual
/// places. The AI tools only work with it.
pub fn find_agent_studio(app: &AppHandle) -> Option<PathBuf> {
    let said = crate::agentlink::dir(app).and_then(|d| std::fs::read_to_string(d.join("status.json")).ok())
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .and_then(|v| v.get("exe").and_then(Value::as_str).map(PathBuf::from));
    let mut c: Vec<PathBuf> = said.into_iter().collect();
    if cfg!(target_os = "macos") {
        c.extend(["/Applications/Agent Studio.app".into(), home().join("Applications/Agent Studio.app")]);
    } else if cfg!(windows) {
        for v in ["LOCALAPPDATA", "ProgramFiles"] {
            if let Some(b) = std::env::var_os(v) {
                c.push(PathBuf::from(&b).join("Agent Studio").join("agent-studio.exe"));
                c.push(PathBuf::from(b).join("Programs").join("Agent Studio").join("agent-studio.exe"));
            }
        }
    } else {
        c.extend(["/usr/bin/agent-studio".into(), "/usr/local/bin/agent-studio".into(), home().join(".local/bin/agent-studio")]);
    }
    c.into_iter().find(|p| p.exists())
}

/// Whether Codex has someone signed in, from `codex login status` (it says so on stderr and fails when not).
pub fn codex_signed_in(ok: bool, out: &str) -> (bool, String) {
    let line = out.lines().map(str::trim).find(|l| l.starts_with("Logged in") || l.starts_with("API key")).unwrap_or("");
    (ok && !line.is_empty(), line.to_string())
}

/// Which AI answers: the one asked for when it is signed in, else the other one that is (Claude first); "" = none.
pub fn engine(wish: &str, claude: bool, codex: bool) -> &'static str {
    match (wish, claude, codex) {
        ("codex", _, true) => "codex",
        (_, true, _) => "claude",
        (_, _, true) => "codex",
        _ => "",
    }
}

/// Removes what a surrounding Claude Code session put into the environment, so the run uses its own sign-in.
fn clean_env(c: &mut Command) {
    for (k, _) in std::env::vars_os() {
        let k = k.to_string_lossy();
        if k == "CLAUDECODE" || k.starts_with("CLAUDE_CODE_") || k.starts_with("CLAUDE_AGENT_SDK") || k == "CLAUDE_PID" || k == "CLAUDE_EFFORT" {
            c.env_remove(k.as_ref());
        }
    }
}

/// What Claude is told in every request: a school helper that only reads and answers in the asked format.
pub fn system_prompt(de: bool) -> String {
    if de {
        "Du hilfst einer Schülerin oder einem Schüler in Plan Studio (Schulplaner) — ohne Fenster, niemand kann dir während der Antwort antworten. \
Du darfst nur Dateien lesen (die Dateien und Ordner, die genannt werden), nichts ändern und nicht ins Internet. \
Plan Studio übernimmt deine Antwort selbst (Einträge, Karteikarten, eine neue Datei). Halte dich genau an das verlangte Format, \
erkläre altersgerecht und richtig, und antworte auf Deutsch.".into()
    } else {
        "You help a student in Plan Studio (a school planner) — without a window, nobody can answer you while you answer. \
You may only read files (the files and folders named), change nothing and not use the internet. \
Plan Studio takes over your answer itself (entries, flashcards, a new file). Keep exactly to the format asked for, \
explain clearly and correctly for a student, and answer in English.".into()
    }
}

/// The arguments of `claude` for one request (the prompt goes to its input).
pub fn args(de: bool, extra_dirs: &[String], model: &str) -> Vec<String> {
    let settings = json!({"permissions": {"allow": ["Read", "Glob", "Grep", "LS"], "deny": ["Bash", "Edit", "Write", "MultiEdit", "NotebookEdit", "WebFetch", "WebSearch"], "additionalDirectories": extra_dirs}});
    let mut a: Vec<String> = ["-p", "--output-format", "json", "--permission-mode", "dontAsk", "--setting-sources", ""].map(String::from).to_vec();
    a.extend(["--settings".into(), settings.to_string(), "--append-system-prompt".into(), system_prompt(de)]);
    if !model.trim().is_empty() { a.extend(["--model".into(), model.trim().into()]); }
    a
}

/// A value for `codex -c key=value` (TOML; a JSON string is a valid TOML string).
fn toml_str(s: &str) -> String { serde_json::to_string(s).unwrap_or_else(|_| "\"\"".into()) }

/// The arguments of `codex` for one request (the prompt goes to its input): read-only sandbox, no web, no config or
/// rules of the person's own. Images are given to it directly (it can't look at them with its shell).
pub fn codex_args(de: bool, images: &[String]) -> Vec<String> {
    let mut a: Vec<String> = vec!["exec".into()];
    // `--image` takes several values, so it comes before the other options (which end it).
    for i in images { a.extend(["--image".into(), i.clone()]); }
    a.extend(["--json", "--skip-git-repo-check", "--ignore-user-config", "--ignore-rules", "--sandbox", "read-only"].map(String::from));
    for (k, v) in [("approval_policy", toml_str("never")), ("web_search", toml_str("disabled")), ("developer_instructions", toml_str(&system_prompt(de)))] {
        a.extend(["-c".into(), format!("{k}={v}")]);
    }
    a.push("-".into());
    a
}

/// Codex's answer from `codex exec --json` (one event per line): the agent's last message, or the error.
pub fn codex_result_of(out: &str) -> (String, bool) {
    let (mut last, mut error, mut failed) = (String::new(), String::new(), false);
    for line in out.lines() {
        let Ok(j) = serde_json::from_str::<Value>(line.trim()) else { continue };
        let msg = |p: &str| j.pointer(p).and_then(Value::as_str).unwrap_or("").trim().to_string();
        match j.get("type").and_then(Value::as_str) {
            Some("item.completed") if j.pointer("/item/type").and_then(Value::as_str) == Some("agent_message") && !msg("/item/text").is_empty() => last = msg("/item/text"),
            Some("turn.completed") => { let empty = last.is_empty(); return (last, empty); }
            Some("turn.failed") => { failed = true; error = msg("/error/message"); }
            Some("error") => error = msg("/message"),
            _ => {}
        }
    }
    if !failed && !last.is_empty() { return (last, false); }
    (if error.is_empty() { out.trim().chars().take(2000).collect() } else { error }, true)
}

/// Claude's answer from its JSON output: (text, is it an error).
pub fn result_of(out: &str) -> (String, bool) {
    // The JSON result is the last line that parses (some versions print warnings before it).
    for line in out.lines().rev() {
        if let Ok(j) = serde_json::from_str::<Value>(line.trim()) {
            if j.get("type").and_then(Value::as_str) == Some("result") || j.get("result").is_some() {
                let text = j.get("result").and_then(Value::as_str).unwrap_or("").trim().to_string();
                let err = j.get("is_error").and_then(Value::as_bool).unwrap_or(false) || j.get("subtype").and_then(Value::as_str).is_some_and(|s| s.starts_with("error"));
                return (text, err);
            }
        }
    }
    (out.trim().chars().take(2000).collect(), true)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    /// Where Agent Studio is (None: not installed — then no AI tool works).
    agent_studio: Option<String>,
    path: Option<String>,
    version: String,
    logged_in: bool,
    who: String,
    codex: Option<String>,
    codex_logged_in: bool,
    codex_how: String,
    /// The AI that answers ("claude", "codex"; "" = none can).
    engine: String,
}

/// Whether Agent Studio is installed, whether Claude Code and Codex are there and someone is signed in, and which AI
/// answers (`wish`: "claude", "codex" or "" for Claude first).
#[tauri::command]
pub async fn ai_status(app: AppHandle, own: String, wish: String) -> Status {
    let agent_studio = find_agent_studio(&app).map(|p| p.to_string_lossy().into_owned());
    let (path, version, logged_in, who) = match find_claude(&own) {
        None => (None, String::new(), false, String::new()),
        Some(p) => {
            let run = |args: &[&str]| {
                let mut c = command(&p);
                c.args(args);
                clean_env(&mut c);
                c.output().ok().map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string()).unwrap_or_default()
            };
            let version = run(&["--version"]);
            let st: Value = serde_json::from_str(&run(&["auth", "status"])).unwrap_or(Value::Null);
            let who = ["email", "account", "orgName"].iter().find_map(|k| st.get(*k).and_then(Value::as_str)).unwrap_or("").to_string();
            (Some(p.to_string_lossy().into_owned()), version, st.get("loggedIn").and_then(Value::as_bool).unwrap_or(false), who)
        }
    };
    let codex = find_codex();
    let (codex_logged_in, codex_how) = codex.as_ref().and_then(|p| command(p).args(["login", "status"]).output().ok())
        .map(|o| codex_signed_in(o.status.success(), &format!("{}\n{}", String::from_utf8_lossy(&o.stderr), String::from_utf8_lossy(&o.stdout))))
        .unwrap_or_default();
    let engine = if agent_studio.is_some() { engine(&wish, logged_in, codex_logged_in) } else { "" }.to_string();
    Status { agent_studio, path, version, logged_in, who, codex: codex.map(|p| p.to_string_lossy().into_owned()), codex_logged_in, codex_how, engine }
}

/// Asks Claude; the answer comes as an "ai-done" event {id, ok, text}. `dir` is where Claude starts (the school
/// folder or a file's folder), `files` are named in the prompt by the UI and their folders are allowed to read.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn ai_ask(app: AppHandle, id: String, prompt: String, dir: String, files: Vec<String>, own: String, model: String, lang: String, engine: String) -> Result<(), String> {
    let de = lang == "de";
    if find_agent_studio(&app).is_none() {
        return Err(if de { "Agent Studio ist nicht installiert — die KI-Werkzeuge brauchen Agent Studio" } else { "Agent Studio is not installed — the AI tools need Agent Studio" }.into());
    }
    let codex = engine == "codex";
    let p = if codex { find_codex().ok_or("Codex not found")? } else { find_claude(&own).ok_or("Claude Code not found")? };
    let cwd = if !dir.trim().is_empty() && Path::new(&dir).is_dir() { PathBuf::from(&dir) } else {
        let d = app.path().app_data_dir().map_err(|e| e.to_string())?.join("ai");
        std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
        d
    };
    let mut extra: Vec<String> = Vec::new();
    for f in &files {
        if let Some(parent) = Path::new(f).parent() {
            let s = parent.to_string_lossy().into_owned();
            if !parent.starts_with(&cwd) && !extra.contains(&s) { extra.push(s); }
        }
    }
    let images: Vec<String> = files.iter().filter(|f| image_ext(f).is_some()).cloned().collect();
    let mut c = command(&p);
    c.args(if codex { codex_args(de, &images) } else { args(de, &extra, &model) }).current_dir(&cwd).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
    clean_env(&mut c);
    let mut child = c.spawn().map_err(|e| e.to_string())?;
    if let Some(mut i) = child.stdin.take() { let _ = i.write_all(prompt.as_bytes()); }
    RUNNING.lock().unwrap().get_or_insert_with(HashMap::new).insert(id.clone(), child.id());
    std::thread::spawn(move || {
        let out = child.wait_with_output();
        let stopped = RUNNING.lock().unwrap().get_or_insert_with(HashMap::new).remove(&id).is_none();
        let ev = match out {
            _ if stopped => json!({"id": id, "ok": false, "stopped": true, "text": ""}),
            Ok(o) => {
                let out = String::from_utf8_lossy(&o.stdout);
                let (text, err) = if codex { codex_result_of(&out) } else { result_of(&out) };
                let err = err || (!o.status.success() && text.is_empty());
                let text = if err && text.is_empty() { String::from_utf8_lossy(&o.stderr).trim().chars().take(1500).collect() } else { text };
                json!({"id": id, "ok": !err, "text": text})
            }
            Err(e) => json!({"id": id, "ok": false, "text": e.to_string()}),
        };
        let _ = app.emit("ai-done", ev);
    });
    Ok(())
}

/// The image types Claude can read (its Read tool shows them to it).
pub const IMAGE_EXT: [&str; 5] = ["png", "jpg", "jpeg", "gif", "webp"];

/// The file extension of an image name, if Claude can read that type ("Foto.JPG" → "jpg").
pub fn image_ext(name: &str) -> Option<String> {
    let ext = Path::new(name).extension()?.to_string_lossy().to_lowercase();
    IMAGE_EXT.contains(&ext.as_str()).then_some(ext)
}

/// Picks images (photos, screenshots of a vocabulary list) for Claude to read.
#[tauri::command]
pub async fn ai_pick_images(app: AppHandle) -> Vec<String> {
    crate::shared::file_dialog(&app).add_filter("Images", &IMAGE_EXT).blocking_pick_files().unwrap_or_default().into_iter()
        .filter_map(|f| f.into_path().ok()).map(|p| p.to_string_lossy().into_owned()).collect()
}

/// What a test can be handed in as for the Test-Coach: a photo or screenshot, or a PDF (a scan).
pub fn upload_ext(name: &str) -> Option<String> {
    let ext = Path::new(name).extension()?.to_string_lossy().to_lowercase();
    (ext == "pdf" || IMAGE_EXT.contains(&ext.as_str())).then_some(ext)
}

/// Picks photos, screenshots or PDFs of a test for the Test-Coach.
#[tauri::command]
pub async fn ai_pick_uploads(app: AppHandle) -> Vec<String> {
    let mut exts: Vec<&str> = IMAGE_EXT.to_vec();
    exts.push("pdf");
    crate::shared::file_dialog(&app).add_filter("Images, PDF", &exts).blocking_pick_files().unwrap_or_default().into_iter()
        .filter_map(|f| f.into_path().ok()).map(|p| p.to_string_lossy().into_owned()).collect()
}

/// Saves a pasted or dropped image in the app's own folder (so Claude can read it) and returns its path. Images
/// saved there more than a week ago are cleared out.
#[tauri::command]
pub fn ai_save_image(app: AppHandle, name: String, data: Vec<u8>) -> Result<String, String> {
    let ext = image_ext(&name).ok_or("not an image (PNG, JPG, GIF, WebP)")?;
    save_upload(&app, &ext, data)
}

/// The same for a test dropped onto the Test-Coach: an image or a PDF.
#[tauri::command]
pub fn ai_save_upload(app: AppHandle, name: String, data: Vec<u8>) -> Result<String, String> {
    let ext = upload_ext(&name).ok_or("not an image or PDF")?;
    save_upload(&app, &ext, data)
}

fn save_upload(app: &AppHandle, ext: &str, data: Vec<u8>) -> Result<String, String> {
    if data.is_empty() || data.len() > 30 * 1024 * 1024 { return Err("image too big".into()); }
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join("ai").join("images");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let week = std::time::Duration::from_secs(7 * 24 * 3600);
    for e in std::fs::read_dir(&dir).into_iter().flatten().flatten() {
        if e.metadata().ok().and_then(|m| m.modified().ok()).and_then(|t| t.elapsed().ok()).is_some_and(|age| age > week) { let _ = std::fs::remove_file(e.path()); }
    }
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    let p = dir.join(format!("image-{stamp}.{ext}"));
    std::fs::write(&p, data).map_err(|e| e.to_string())?;
    Ok(p.to_string_lossy().into_owned())
}

/// Stops a request.
#[tauri::command]
pub fn ai_stop(id: String) -> bool {
    let Some(pid) = RUNNING.lock().unwrap().get_or_insert_with(HashMap::new).remove(&id) else { return false };
    let _ = if cfg!(windows) { command("taskkill").args(["/PID", &pid.to_string(), "/T", "/F"]).output() } else { command("kill").arg(pid.to_string()).output() };
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn claude_may_only_read() {
        let a = args(true, &["/x/Mathe".into()], "sonnet");
        assert_eq!(&a[..5], &["-p", "--output-format", "json", "--permission-mode", "dontAsk"]);
        assert_eq!(a[a.iter().position(|x| x == "--setting-sources").unwrap() + 1], "");
        let s: Value = serde_json::from_str(&a[a.iter().position(|x| x == "--settings").unwrap() + 1]).unwrap();
        assert_eq!(s["permissions"]["allow"], json!(["Read", "Glob", "Grep", "LS"]));
        assert!(s["permissions"]["deny"].as_array().unwrap().iter().any(|x| x == "Write") && s["permissions"]["deny"].as_array().unwrap().iter().any(|x| x == "WebFetch"));
        assert_eq!(s["permissions"]["additionalDirectories"], json!(["/x/Mathe"]));
        assert!(a.windows(2).any(|w| w == ["--model", "sonnet"]));
        assert!(a[a.iter().position(|x| x == "--append-system-prompt").unwrap() + 1].contains("nur Dateien lesen"));
        assert!(!args(false, &[], "").contains(&"--model".to_string()));
    }

    #[test]
    fn knows_images() {
        assert_eq!(image_ext("Vokabeln.JPG").as_deref(), Some("jpg"));
        assert_eq!(image_ext("/a/b/screen shot.png").as_deref(), Some("png"));
        assert_eq!(image_ext("liste.pdf"), None);
        assert_eq!(image_ext("png"), None);
        assert_eq!(image_ext("x.heic"), None);
        assert_eq!(upload_ext("Test Scan.PDF").as_deref(), Some("pdf"));
        assert_eq!(upload_ext("Seite 1.jpeg").as_deref(), Some("jpeg"));
        assert_eq!(upload_ext("notizen.docx"), None);
    }

    #[test]
    fn codex_may_only_read() {
        let a = codex_args(true, &["/x/Seite 1.png".into()]);
        assert_eq!(&a[..3], &["exec", "--image", "/x/Seite 1.png"], "images before the other options");
        assert!(a.windows(2).any(|w| w == ["--sandbox", "read-only"]));
        assert!(a.contains(&"--ignore-user-config".to_string()) && a.contains(&"--ignore-rules".to_string()));
        assert!(a.windows(2).any(|w| w == ["-c", "web_search=\"disabled\""]) && a.windows(2).any(|w| w == ["-c", "approval_policy=\"never\""]));
        let v = a.iter().find_map(|x| x.strip_prefix("developer_instructions=")).unwrap();
        assert!(serde_json::from_str::<String>(v).unwrap().contains("nur Dateien lesen") && !v.contains('\n'));
        assert!(!a.iter().any(|x| x.contains("danger") || x == "workspace-write"));
        assert_eq!(a.last().unwrap(), "-");
        assert!(!codex_args(false, &[]).contains(&"--image".to_string()));
    }

    #[test]
    fn picks_the_ai() {
        assert_eq!(engine("", true, true), "claude");
        assert_eq!(engine("codex", true, true), "codex");
        assert_eq!(engine("claude", false, true), "codex", "the other one when the wished one isn't signed in");
        assert_eq!(engine("codex", true, false), "claude");
        assert_eq!(engine("", false, false), "");
        assert_eq!(codex_signed_in(true, "WARNING: x\nLogged in using ChatGPT\n"), (true, "Logged in using ChatGPT".into()));
        assert!(!codex_signed_in(false, "Not logged in").0);
    }

    #[test]
    fn reads_codex_answers() {
        let ok = "{\"type\":\"thread.started\",\"thread_id\":\"t\"}\n{\"type\":\"item.completed\",\"item\":{\"type\":\"agent_message\",\"text\":\" Fertig. \"}}\n{\"type\":\"turn.completed\",\"usage\":{}}";
        assert_eq!(codex_result_of(ok), ("Fertig.".into(), false));
        let bad = "{\"type\":\"error\",\"message\":\"Reconnecting 1/5\"}\n{\"type\":\"turn.failed\",\"error\":{\"message\":\"usage limit\"}}";
        assert_eq!(codex_result_of(bad), ("usage limit".into(), true));
        assert_eq!(codex_result_of("oops"), ("oops".into(), true));
    }

    #[test]
    fn reads_the_answer() {
        assert_eq!(result_of(r#"{"type":"result","subtype":"success","is_error":false,"result":" Fertig. "}"#), ("Fertig.".into(), false));
        assert_eq!(result_of("warning: x\n{\"type\":\"result\",\"subtype\":\"error_max_turns\",\"result\":\"\"}\n"), ("".into(), true));
        assert_eq!(result_of("not json"), ("not json".into(), true));
    }
}
