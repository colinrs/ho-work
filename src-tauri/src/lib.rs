use std::process::{Child, Command};
use std::sync::Mutex;
use tauri::{Emitter, Manager};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{TrayIconBuilder, TrayIconEvent};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut};

struct ServerProcess(Mutex<Option<Child>>);

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let server = start_server(app.handle());
            app.manage(ServerProcess(Mutex::new(server)));

            // 注册全局热键 CmdOrCtrl+Shift+Q 用于切换 FloatWindow
            register_float_hotkey(app.handle())?;

            // 创建系统托盘
            setup_tray(app)?;

            Ok(())
        })
        .on_window_event(|window, event| {
            match event {
                tauri::WindowEvent::Destroyed => {
                    if let Some(state) = window.app_handle().try_state::<ServerProcess>() {
                        if let Ok(mut guard) = state.0.lock() {
                            if let Some(mut child) = guard.take() {
                                let _ = child.kill();
                            }
                        }
                    }
                }
                tauri::WindowEvent::CloseRequested { api, .. } => {
                    // For main window: hide to tray instead of quitting
                    // JS side controls actual close behavior via onCloseRequested
                    // Here we just emit an event so JS can decide
                    if window.label() == "main" {
                        let _ = window.emit("window-close-requested", ());
                        api.prevent_close();
                    }
                }
                _ => {}
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

fn setup_tray(app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let quit = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
    let show = MenuItem::with_id(app, "show", "显示主窗口", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &quit])?;

    let _tray = TrayIconBuilder::new()
        .menu(&menu)
        .icon(app.default_window_icon().unwrap().clone())
        .tooltip("AI Agent")
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { .. } = event {
                let app = tray.app_handle();
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.show();
                    let _ = win.set_focus();
                }
            }
        })
        .on_menu_event(|app, event| {
            match event.id.as_ref() {
                "quit" => {
                    // Kill server before exit
                    if let Some(state) = app.try_state::<ServerProcess>() {
                        if let Ok(mut guard) = state.0.lock() {
                            if let Some(mut child) = guard.take() {
                                let _ = child.kill();
                            }
                        }
                    }
                    app.exit(0);
                }
                "show" => {
                    if let Some(win) = app.get_webview_window("main") {
                        let _ = win.show();
                        let _ = win.set_focus();
                    }
                }
                _ => {}
            }
        })
        .build(app)?;

    Ok(())
}

/// 注册 CmdOrCtrl+Shift+Q 全局热键，toggle FloatWindow 显示/隐藏
fn register_float_hotkey(app: &tauri::AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    #[cfg(target_os = "macos")]
    let modifier = Modifiers::SUPER | Modifiers::SHIFT;
    #[cfg(not(target_os = "macos"))]
    let modifier = Modifiers::CONTROL | Modifiers::SHIFT;

    let shortcut = Shortcut::new(Some(modifier), Code::KeyQ);
    let app_handle = app.clone();

    let result = app.global_shortcut().on_shortcut(shortcut, move |_app, _shortcut, _event| {
        toggle_float_window(&app_handle);
    });

    if let Err(e) = result {
        eprintln!("[hotkey] 注册失败: {e}");
        if let Some(main_win) = app.get_webview_window("main") {
            let _ = main_win.emit("hotkey-conflict", ());
        }
    }

    Ok(())
}

/// Toggle FloatWindow：已显示则隐藏，已隐藏则显示并聚焦
fn toggle_float_window(app: &tauri::AppHandle) {
    if let Some(win) = app.get_webview_window("float") {
        let visible = win.is_visible().unwrap_or(false);
        if visible {
            let _ = win.hide();
        } else {
            let _ = win.show();
            let _ = win.set_focus();
        }
    }
}

fn start_server(app: &tauri::AppHandle) -> Option<Child> {
    if cfg!(debug_assertions) {
        return None;
    }

    let exe_dir = app.path().resource_dir().ok()?;
    let server_bin = exe_dir.join("server");
    let data_dir = app.path().app_data_dir().ok()?;

    Command::new(server_bin)
        .env("DATA_DIR", data_dir)
        .env("PORT", "3001")
        .spawn()
        .ok()
}
