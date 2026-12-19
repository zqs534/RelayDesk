#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod api;
mod parser;
mod store;
#[cfg(test)]
mod tests;
mod validation;
mod wire;

use std::{
    env,
    path::PathBuf,
    sync::{Arc, Mutex},
};
use store::{choose_dir, Store};
use tauri::{webview::NewWindowResponse, Manager, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;
use validation::Result;

#[derive(Clone)]
struct Desktop {
    root: PathBuf,
    // Serialize the complete read-modify-write cycle, including journal replay.
    storage: Arc<Mutex<Option<Store>>>,
}
impl Desktop {
    fn with_store<T>(&self, task: impl FnOnce(&Store) -> Result<T>) -> Result<T> {
        let mut lock = self.storage.lock().map_err(|_| "数据服务异常")?;
        if lock.is_none() {
            *lock = Some(Store::open(&self.root)?);
        }
        task(lock.as_ref().unwrap())
    }
}

#[tauri::command]
async fn request(
    state: tauri::State<'_, Desktop>,
    method: String,
    path: String,
    body: String,
) -> Result<String> {
    let desk = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let limit = if path == "backup/import" {
            validation::MAX_BACKUP
        } else {
            validation::MAX_REQUEST
        };
        validation::require(body.len() <= limit, "请求体过大")?;
        let body = wire::decode(&body)?;
        let response = desk.with_store(|store| api::dispatch(store, &path, &method, body))?;
        wire::encode(&response, false)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
fn data_directory(state: tauri::State<'_, Desktop>) -> Result<String> {
    state.with_store(Store::directory)
}
#[tauri::command]
fn open_data_directory(app: tauri::AppHandle, state: tauri::State<'_, Desktop>) -> Result<()> {
    app.opener()
        .open_path(state.with_store(Store::directory)?, None::<&str>)
        .map_err(|e| e.to_string())
}

fn internal(url: &url::Url) -> bool {
    matches!(
        url.origin().ascii_serialization().as_str(),
        "http://tauri.localhost" | "https://tauri.localhost"
    ) || (cfg!(debug_assertions) && url.origin().ascii_serialization() == "http://127.0.0.1:1420")
}
fn external(app: &tauri::AppHandle, url: &url::Url) {
    if matches!(url.scheme(), "http" | "https") && !internal(url) {
        if let Err(e) = app.opener().open_url(url.as_str(), None::<&str>) {
            eprintln!("打开外部链接失败：{e}");
        }
    }
}
fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(
            tauri_plugin_opener::Builder::new()
                .open_js_links_on_click(false)
                .build(),
        )
        .setup(|app| {
            let exe = env::current_exe()?;
            let bin = exe.parent().ok_or("无法确定应用目录")?;
            let root = choose_dir(
                env::var_os("RELAYDESK_DATA_DIR").map(PathBuf::from),
                bin,
                &app.path().app_data_dir()?,
                env::args_os().any(|a| a == "--portable"),
            );
            app.manage(Desktop {
                root,
                storage: Arc::default(),
            });
            let nav = app.handle().clone();
            let popup = nav.clone();
            WebviewWindowBuilder::from_config(app, &app.config().app.windows[0])?
                .on_navigation(move |url| {
                    if internal(url) {
                        true
                    } else {
                        external(&nav, url);
                        false
                    }
                })
                .on_new_window(move |url, _| {
                    external(&popup, &url);
                    NewWindowResponse::Deny
                })
                .build()?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            request,
            data_directory,
            open_data_directory
        ])
        .run(tauri::generate_context!())
        .expect("RelayDesk 启动失败");
}
