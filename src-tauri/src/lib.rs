//! Wolfcam Wrapper backend: demo parsing, library and highlight searches, starting
//! WolfcamQL, and rendering.
//!
//! Commands that touch the disk or a child process are marked `async` so they
//! run on the worker pool instead of blocking the window's event loop.

pub mod demo;
pub mod library;
pub mod paths;
pub mod render;
pub mod session;

use serde_json::Value;
use session::{Session, Sink};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager, State};

struct AppSink(AppHandle);

impl Sink for AppSink {
    fn emit(&self, event: &str, payload: Value) {
        let _ = self.0.emit(event, payload);
    }
}

#[derive(Default)]
struct Backend {
    session: Arc<Session>,
    render_cancel: Arc<AtomicBool>,
    render_running: Arc<AtomicBool>,
}

fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let d = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    Ok(d)
}

/// Data folder of the app under its old name, WolfDeck.
const OLD_IDENTIFIER: &str = "io.github.wolfdeck.app";

/// Brings settings, profiles, clips, keys and search forms over from the WolfDeck data folder
/// the first time the app starts under its new name. The demo cache is rebuilt instead.
fn migrate_old_data(new: &Path) {
    let Some(old) = new.parent().map(|p| p.join(OLD_IDENTIFIER)) else { return };
    // The webview creates the folder for its own caches before this runs, so look for our files.
    let has_store = |dir: &Path| {
        std::fs::read_dir(dir).into_iter().flatten().flatten().any(|e| e.path().extension().is_some_and(|x| x == "json"))
    };
    if !old.is_dir() || has_store(new) {
        return;
    }
    if std::fs::create_dir_all(new).is_err() {
        return;
    }
    for e in std::fs::read_dir(&old).into_iter().flatten().flatten() {
        let path = e.path();
        let is_store = path.extension().is_some_and(|x| x == "json") && path.file_name().is_some_and(|n| n != "library.json");
        if path.is_file() && is_store {
            let _ = std::fs::copy(&path, new.join(e.file_name()));
        }
    }
}

fn store_file(app: &AppHandle, name: &str) -> Result<PathBuf, String> {
    if name.is_empty() || !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return Err("invalid store name".into());
    }
    Ok(data_dir(app)?.join(format!("{name}.json")))
}

#[tauri::command]
fn store_load(app: AppHandle, name: String) -> Result<Value, String> {
    let f = store_file(&app, &name)?;
    match std::fs::read(&f) {
        Ok(b) => serde_json::from_slice(&b).map_err(|e| format!("{}: {e}", f.display())),
        Err(_) => Ok(Value::Null),
    }
}

#[tauri::command]
fn store_save(app: AppHandle, name: String, value: Value) -> Result<(), String> {
    let f = store_file(&app, &name)?;
    let tmp = f.with_extension("json.tmp");
    std::fs::write(&tmp, serde_json::to_vec_pretty(&value).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, &f).map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn detect_paths() -> paths::Detected {
    paths::detect()
}

#[tauri::command(async)]
fn check_install(exe: String, home: String, ql_path: String) -> paths::InstallStatus {
    paths::check_install(&exe, &home, &ql_path)
}

#[tauri::command]
async fn sync_paks(exe: String, home: String, ql_path: String) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || paths::sync_paks(&exe, &home, &ql_path)).await.map_err(|e| e.to_string())?
}

#[tauri::command(async)]
fn list_game_files(exe: String, home: String, sub: String, exts: Vec<String>) -> Vec<paths::GameFile> {
    let exts: Vec<&str> = exts.iter().map(|s| s.as_str()).collect();
    paths::list_game_files(&exe, &home, &sub, &exts)
}

#[tauri::command(async)]
fn install_hud(exe: String, home: String, menu: String) -> Result<String, String> {
    paths::install_hud(&exe, &home, &menu)
}

/// Absolute path of a folder below `<home>/wolfcam-ql` (videos, screenshots,
/// demos ...), created if needed, plus the free space on its volume.
#[tauri::command(async)]
fn game_folder(home: String, sub: String) -> Result<(String, Option<u64>), String> {
    if !sub.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return Err("invalid folder name".into());
    }
    let dir = session::game_home(&home).join(&sub);
    std::fs::create_dir_all(&dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    Ok((dir.to_string_lossy().into_owned(), paths::disk_free(&dir)))
}

#[tauri::command]
async fn installed_maps(exe: String, home: String, ql_path: String) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || paths::installed_maps(&exe, &home, &ql_path)).await.map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn read_binds(home: String) -> Result<Vec<(String, String)>, String> {
    paths::read_binds(&home)
}

/// Opens a folder in the system file manager.
#[tauri::command(async)]
fn open_folder(app: AppHandle, path: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    if !Path::new(&path).is_dir() {
        return Err(format!("folder not found: {path}"));
    }
    app.opener().open_path(path, None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn disk_free(path: String) -> Option<u64> {
    paths::disk_free(Path::new(&path))
}

#[tauri::command(async)]
fn read_text(path: String) -> Result<String, String> {
    let md = std::fs::metadata(&path).map_err(|e| e.to_string())?;
    if md.len() > 2 * 1024 * 1024 {
        return Err("file is too large to edit here".into());
    }
    Ok(String::from_utf8_lossy(&std::fs::read(&path).map_err(|e| e.to_string())?).into_owned())
}

/// Writes a config file below `<home>/wolfcam-ql`; `name` is relative to it.
#[tauri::command]
fn write_game_file(home: String, name: String, text: String) -> Result<String, String> {
    let rel = Path::new(&name);
    if rel.is_absolute() || rel.components().any(|c| !matches!(c, std::path::Component::Normal(_))) {
        return Err("invalid file name".into());
    }
    let f = session::game_home(&home).join(rel);
    if let Some(p) = f.parent() {
        std::fs::create_dir_all(p).map_err(|e| e.to_string())?;
    }
    std::fs::write(&f, text).map_err(|e| e.to_string())?;
    Ok(f.to_string_lossy().into_owned())
}

#[tauri::command]
async fn scan_library(app: AppHandle, dirs: Vec<String>, force: bool) -> Result<Vec<library::DemoEntry>, String> {
    let cache = data_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        library::scan(&cache, &dirs, force, |done, total| {
            let _ = app.emit("library-progress", serde_json::json!({ "done": done, "total": total }));
        })
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_demo(app: AppHandle, path: String) -> Result<demo::DemoInfo, String> {
    let cache = data_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || library::get_demo(&cache, &path)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn search_frags(app: AppHandle, paths: Vec<String>, filter: library::FragFilter) -> Result<Vec<library::Frag>, String> {
    let cache = data_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || library::search_frags(&cache, &paths, &filter)).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn search_clutches(app: AppHandle, paths: Vec<String>, filter: library::ClutchFilter) -> Result<Vec<library::ClutchHit>, String> {
    let cache = data_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || library::search_clutches(&cache, &paths, &filter)).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn search_games(app: AppHandle, paths: Vec<String>, filter: library::GameFilter) -> Result<Vec<library::GameStat>, String> {
    let cache = data_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || library::search_games(&cache, &paths, &filter)).await.map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn demo_trash(paths: Vec<String>) -> Result<(), String> {
    trash::delete_all(&paths).map_err(|e| e.to_string())
}

#[tauri::command]
fn demo_rename(path: String, new_name: String) -> Result<String, String> {
    let from = Path::new(&path);
    if new_name.is_empty() || new_name.contains(['/', '\\']) {
        return Err("invalid file name".into());
    }
    // The demo keeps its own extension, or it would stop being recognised as a demo.
    let ext = from.extension().map(|e| e.to_string_lossy().into_owned()).unwrap_or_default();
    let stem = new_name.strip_suffix(&format!(".{ext}")).unwrap_or(&new_name);
    if stem.trim().is_empty() {
        return Err("invalid file name".into());
    }
    let to = from.with_file_name(if ext.is_empty() { stem.to_string() } else { format!("{stem}.{ext}") });
    if to.exists() {
        return Err("a file with that name already exists".into());
    }
    std::fs::rename(from, &to).map_err(|e| e.to_string())?;
    Ok(to.to_string_lossy().into_owned())
}

#[tauri::command(async)]
fn demo_move(paths: Vec<String>, dir: String) -> Result<u32, String> {
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let mut moved = 0;
    for p in paths {
        let from = Path::new(&p);
        let Some(name) = from.file_name() else { continue };
        let to = Path::new(&dir).join(name);
        if to.exists() {
            return Err(format!("{} already exists in the target folder", name.to_string_lossy()));
        }
        if std::fs::rename(from, &to).is_err() {
            std::fs::copy(from, &to).map_err(|e| e.to_string())?; // other volume
            std::fs::remove_file(from).map_err(|e| e.to_string())?;
        }
        moved += 1;
    }
    Ok(moved)
}

#[tauri::command(async)]
fn launch(app: AppHandle, state: State<Backend>, spec: session::LaunchSpec) -> Result<session::Launched, String> {
    if state.render_running.load(Ordering::Relaxed) {
        return Err("a render is in progress".into());
    }
    state.session.launch(spec, Arc::new(AppSink(app)))
}

#[tauri::command]
async fn stop_wolfcam(app: AppHandle, state: State<'_, Backend>) -> Result<(), String> {
    let session = state.session.clone();
    tauri::async_runtime::spawn_blocking(move || session.stop()).await.map_err(|e| e.to_string())?;
    let _ = app.emit("wolfcam-state", serde_json::json!({ "running": false }));
    Ok(())
}

#[tauri::command]
fn wolfcam_running(state: State<Backend>) -> bool {
    state.session.is_running()
}

#[tauri::command(async)]
fn start_render(app: AppHandle, state: State<Backend>, jobs: Vec<render::RenderJob>, base: render::RenderBase) -> Result<(), String> {
    if state.render_running.swap(true, Ordering::SeqCst) {
        return Err("a render is already in progress".into());
    }
    state.session.stop();
    state.render_cancel.store(false, Ordering::SeqCst);
    let (cancel, running) = (state.render_cancel.clone(), state.render_running.clone());
    std::thread::spawn(move || {
        render::run_queue(jobs, base, Arc::new(AppSink(app)), cancel);
        running.store(false, Ordering::SeqCst);
    });
    Ok(())
}

#[tauri::command]
fn cancel_render(state: State<Backend>) {
    state.render_cancel.store(true, Ordering::SeqCst);
}

#[tauri::command]
fn render_running(state: State<Backend>) -> bool {
    state.render_running.load(Ordering::Relaxed)
}

#[tauri::command(async)]
fn ffmpeg_version(path: String) -> Result<String, String> {
    render::ffmpeg_version(&path)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(Backend::default())
        .setup(|app| {
            if let Ok(dir) = app.path().app_data_dir() {
                migrate_old_data(&dir);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            store_load,
            store_save,
            detect_paths,
            check_install,
            sync_paks,
            list_game_files,
            read_text,
            write_game_file,
            install_hud,
            game_folder,
            disk_free,
            open_folder,
            read_binds,
            installed_maps,
            scan_library,
            get_demo,
            search_frags,
            search_clutches,
            search_games,
            demo_trash,
            demo_rename,
            demo_move,
            launch,
            stop_wolfcam,
            wolfcam_running,
            start_render,
            cancel_render,
            render_running,
            ffmpeg_version,
        ])
        .on_window_event(|window, event| {
            // A render's engine has nothing driving it once the app is gone. A demo opened
            // for watching stays open: it does not depend on Wolfcam Wrapper.
            if let tauri::WindowEvent::Destroyed = event {
                window.state::<Backend>().render_cancel.store(true, Ordering::SeqCst);
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running Wolfcam Wrapper");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn old_data_is_copied_once() {
        let root = std::env::temp_dir().join(format!("wolfcam-wrapper-migrate-{}", std::process::id()));
        let (old, new) = (root.join(OLD_IDENTIFIER), root.join("io.github.wolfcamwrapper.app"));
        std::fs::create_dir_all(old.join("demos")).unwrap();
        std::fs::create_dir_all(new.join("WebKitCache")).unwrap(); // made by the webview first
        std::fs::write(old.join("settings.json"), "{\"a\":1}").unwrap();
        std::fs::write(old.join("library.json"), "{}").unwrap();
        std::fs::write(old.join("demos/x.json"), "{}").unwrap();
        migrate_old_data(&new);
        assert_eq!(std::fs::read_to_string(new.join("settings.json")).unwrap(), "{\"a\":1}");
        assert!(!new.join("library.json").exists() && !new.join("demos").exists(), "the cache is rebuilt, not copied");
        // Later starts leave the new folder alone.
        std::fs::write(old.join("settings.json"), "{\"a\":2}").unwrap();
        migrate_old_data(&new);
        assert_eq!(std::fs::read_to_string(new.join("settings.json")).unwrap(), "{\"a\":1}");
        let _ = std::fs::remove_dir_all(&root);
    }
}
