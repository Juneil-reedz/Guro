pub mod store;
#[cfg(any(feature = "desktop", test))]
mod local_inbox;

#[cfg(feature = "desktop")]
mod desktop {
    use crate::store::{dispatch, Store};
    use serde_json::Value;
    use std::sync::Mutex;
    use tauri::{Manager, State};

    struct App(Mutex<Store>);

    #[tauri::command]
    fn api(state: State<'_, App>, cmd: String, args: Option<Value>) -> Result<Value, String> {
        let mut s = state.0.lock().map_err(|_| "Guro is busy. Try again.".to_string())?;
        dispatch(&mut s, &cmd, &args.unwrap_or(Value::Null))
    }

    #[tauri::command]
    fn list_local_submissions(path: String) -> Result<Value, String> {
        crate::local_inbox::list(std::path::Path::new(&path))
    }

    #[tauri::command]
    fn save_local_attachment(path: String, sender: String, id: String, destination: String) -> Result<(), String> {
        crate::local_inbox::save_attachment(std::path::Path::new(&path), &sender, &id, std::path::Path::new(&destination))
    }

    #[tauri::command]
    fn open_path(path: String) -> Result<(), String> {
        let p = std::path::PathBuf::from(&path);
        if !p.exists() {
            return Err("That file or folder doesn't exist anymore.".into());
        }
        #[cfg(target_os = "windows")]
        let r = std::process::Command::new("explorer").arg(&p).spawn();
        #[cfg(target_os = "macos")]
        let r = std::process::Command::new("open").arg(&p).spawn();
        #[cfg(all(unix, not(target_os = "macos")))]
        let r = std::process::Command::new("xdg-open").arg(&p).spawn();
        r.map(|_| ()).map_err(|e| e.to_string())
    }

    pub fn run() {
        tauri::Builder::default()
            .plugin(tauri_plugin_single_instance::init(|app, _, _| {
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.unminimize();
                    let _ = w.show();
                    let _ = w.set_focus();
                }
            }))
            .plugin(tauri_plugin_dialog::init())
            .plugin(tauri_plugin_opener::init())
            .plugin(tauri_plugin_updater::Builder::new().build())
            .plugin(tauri_plugin_process::init())
            .setup(|app| {
                let dir = app.path().app_data_dir().expect("no app data folder");
                let store = Store::open(&dir).map_err(|e| Box::<dyn std::error::Error>::from(e))?;
                app.manage(App(Mutex::new(store)));
                Ok(())
            })
            .invoke_handler(tauri::generate_handler![api, open_path, list_local_submissions, save_local_attachment])
            .run(tauri::generate_context!())
            .expect("error while running Guro");
    }
}

#[cfg(feature = "desktop")]
pub use desktop::run;
