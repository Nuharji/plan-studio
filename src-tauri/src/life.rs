//! The tab „Leben“ (formerly the app Life Studio): nutrition, training and body. The window part lives in ui/life/
//! (shown in a frame inside Plan Studio); here are its commands. The data file is the same one Life Studio used —
//! `<sync folder>/Life Studio/life.json`, else the data folder of Life Studio (com.studiofamily.lifestudio) next to
//! Plan Studio's — so nothing is lost and both apps can be used side by side.
//!
//! The frame asks for `texts`, `export_file` and `import_file` under the names `life_*` (ui/life/bridge.js), because
//! Plan Studio has commands of the same name.

use crate::{food, health, life_store as store, shared};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Manager};
use tauri_plugin_opener::OpenerExt;

/// The first save of a session keeps a .bak of the old file.
static SAVED_ONCE: AtomicBool = AtomicBool::new(false);

/// Life Studio's own data folder (the identifier it was installed with).
const LIFE_ID: &str = "com.studiofamily.lifestudio";

#[tauri::command]
pub fn life_texts() -> serde_json::Value {
    let parse = |s: &str| serde_json::from_str::<serde_json::Value>(s).unwrap_or_default();
    serde_json::json!({"en": parse(include_str!("../i18n/life-en.json")), "de": parse(include_str!("../i18n/life-de.json"))})
}

/* ---------- The data file ---------- */

fn local_dir(app: &AppHandle) -> Option<PathBuf> {
    let own = app.path().app_data_dir().ok()?;
    Some(own.parent().map(|p| p.join(LIFE_ID)).unwrap_or_else(|| own.join("life")))
}

fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    store::folder(shared::sync_dir(app), local_dir(app)).ok_or_else(|| "no data folder".into())
}

#[tauri::command]
pub fn data_load(app: AppHandle) -> Result<serde_json::Value, String> { store::load(&data_dir(&app)?) }

#[tauri::command]
pub fn data_save(app: AppHandle, data: serde_json::Value) -> Result<u64, String> {
    let first = !SAVED_ONCE.swap(true, Ordering::Relaxed);
    store::save(&data_dir(&app)?, &data, first)
}

/// The file's stamp now (to notice a save from the other computer).
#[tauri::command]
pub fn data_stamp(app: AppHandle) -> u64 { data_dir(&app).map(|d| store::stamp(&d.join(store::FILE))).unwrap_or(0) }

#[tauri::command]
pub fn inbox_take(app: AppHandle) -> Vec<serde_json::Value> { data_dir(&app).map(|d| store::inbox_take(&d)).unwrap_or_default() }

#[tauri::command]
pub fn data_folder_open(app: AppHandle) -> Result<(), String> {
    let d = data_dir(&app)?;
    std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    app.opener().open_path(d.to_string_lossy(), None::<&str>).map_err(|e| e.to_string())
}

/* ---------- Food ---------- */

#[tauri::command]
pub async fn food_search(query: String, lang: String) -> Result<Vec<food::Food>, String> {
    let lang = if lang == "en" { "en" } else { "de" };
    tauri::async_runtime::spawn_blocking(move || food::search(&query, lang)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn food_product(code: String, lang: String) -> Result<Option<food::Food>, String> {
    let lang = if lang == "en" { "en" } else { "de" };
    tauri::async_runtime::spawn_blocking(move || food::product(&code, lang)).await.map_err(|e| e.to_string())?
}

/* ---------- Apple Health ---------- */

/// Asks for export.zip / export.xml; None when cancelled.
#[tauri::command]
pub async fn health_pick(app: AppHandle, label: String) -> Result<Option<String>, String> {
    let Some(f) = shared::file_dialog(&app).add_filter(&label, &["zip", "xml"]).blocking_pick_file() else { return Ok(None) };
    Ok(Some(f.into_path().map_err(|e| e.to_string())?.to_string_lossy().into_owned()))
}

#[tauri::command]
pub async fn health_import(path: String) -> Result<health::Import, String> {
    tauri::async_runtime::spawn_blocking(move || health::import(std::path::Path::new(&path))).await.map_err(|e| e.to_string())?
}

/// The Shortcuts bridge folder: the one chosen, else `<data folder>/Apple Health`.
fn bridge_dir(app: &AppHandle, dir: &str) -> Result<PathBuf, String> {
    if !dir.is_empty() { return Ok(PathBuf::from(dir)); }
    Ok(data_dir(app)?.join("Apple Health"))
}

#[tauri::command]
pub fn bridge_info(app: AppHandle, dir: String) -> Result<serde_json::Value, String> {
    let d = bridge_dir(&app, &dir)?;
    let inp = d.join("health-in.json");
    Ok(serde_json::json!({"dir": d.to_string_lossy(), "in": inp.exists(), "inStamp": store::stamp(&inp), "out": d.join("health-out.json").exists()}))
}

#[tauri::command]
pub fn bridge_pick(app: AppHandle) -> Option<String> {
    shared::file_dialog(&app).blocking_pick_folder().and_then(|f| f.into_path().ok()).map(|p| p.to_string_lossy().into_owned())
}

/// Writes health-out.json (what a Shortcut puts into Apple Health).
#[tauri::command]
pub fn bridge_write(app: AppHandle, dir: String, content: String) -> Result<String, String> {
    let d = bridge_dir(&app, &dir)?;
    std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    let p = d.join("health-out.json");
    let tmp = d.join("health-out.json.tmp");
    std::fs::write(&tmp, content).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, &p).map_err(|e| e.to_string())?;
    Ok(p.to_string_lossy().into_owned())
}

/// Reads health-in.json (what a Shortcut took out of Apple Health).
#[tauri::command]
pub fn bridge_read(app: AppHandle, dir: String) -> Result<Option<std::collections::BTreeMap<String, health::Day>>, String> {
    let p = bridge_dir(&app, &dir)?.join("health-in.json");
    match std::fs::read_to_string(&p) {
        Ok(s) => health::read_bridge(&s).map(Some),
        Err(_) => Ok(None),
    }
}

#[tauri::command]
pub fn bridge_open(app: AppHandle, dir: String) -> Result<(), String> {
    let d = bridge_dir(&app, &dir)?;
    std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    app.opener().open_path(d.to_string_lossy(), None::<&str>).map_err(|e| e.to_string())
}

/* ---------- HealthKit: only on the iPhone (Life Studio's iOS version); a computer uses the export and the bridge ---------- */

#[tauri::command]
pub fn hk_status() -> serde_json::Value {
    serde_json::json!({"direct": false, "platform": std::env::consts::OS})
}

#[tauri::command]
pub fn hk_authorize() -> Result<bool, String> { Err("Apple Health is only reached directly on the iPhone".into()) }

#[tauri::command]
pub fn hk_read() -> Result<health::Import, String> { Err("Apple Health is only reached directly on the iPhone".into()) }

#[tauri::command]
pub fn hk_write() -> Result<u64, String> { Err("Apple Health is only reached directly on the iPhone".into()) }

/* ---------- Backup ---------- */

/// Saves text (CSV / JSON export) where the user chooses.
#[tauri::command]
pub async fn life_export_file(app: AppHandle, name: String, label: String, ext: String, content: String) -> Result<Option<String>, String> {
    let Some(f) = shared::file_dialog(&app).set_file_name(&name).add_filter(&label, &[ext.as_str()]).blocking_save_file() else { return Ok(None) };
    let p = f.into_path().map_err(|e| e.to_string())?;
    // CSV with a BOM so Excel reads the umlauts right.
    let body = if ext == "csv" { format!("\u{feff}{content}") } else { content };
    std::fs::write(&p, body).map_err(|e| e.to_string())?;
    Ok(Some(p.to_string_lossy().into_owned()))
}

/// Reads a JSON backup the user picks.
#[tauri::command]
pub async fn life_import_file(app: AppHandle, label: String) -> Result<Option<String>, String> {
    let Some(f) = shared::file_dialog(&app).add_filter(&label, &["json"]).blocking_pick_file() else { return Ok(None) };
    let p = f.into_path().map_err(|e| e.to_string())?;
    std::fs::read_to_string(&p).map(Some).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn life_texts_parse_and_match() {
        let t = life_texts();
        let (en, de) = (t["en"].as_object().unwrap(), t["de"].as_object().unwrap());
        assert!(en.len() > 100);
        assert!(en.keys().all(|k| de.contains_key(k)), "every English text has a German one");
        assert!(de.keys().all(|k| en.contains_key(k)), "every German text has an English one");
    }
}
