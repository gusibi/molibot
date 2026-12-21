mod app_menu;
mod app_logo;
mod audio;
mod caption_window;
mod computer_use;
mod artifact_protocol;
mod desktop_preferences;
mod imported_themes;
mod miniapp_protocol;
mod native_feedback;
mod plugin_protocol;
pub mod service;
mod supervisor;
mod theme_sources;

use serde::Serialize;
use service::{ServiceOwnership, ServiceStatus};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Manager, RunEvent, Url, WindowEvent};
use tauri_plugin_autostart::ManagerExt as AutostartManagerExt;
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

struct DesktopState {
    service: Arc<Mutex<ServiceStatus>>,
    control: Mutex<Option<std::sync::mpsc::Sender<supervisor::ServiceCommand>>>,
    exit_after_stop: AtomicBool,
}

impl Default for DesktopState {
    fn default() -> Self {
        Self {
            service: Arc::new(Mutex::new(ServiceStatus::default())),
            control: Mutex::new(None),
            exit_after_stop: AtomicBool::new(false),
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DesktopStatus {
    service: ServiceStatus,
    launch_at_login: bool,
    close_behavior: desktop_preferences::CloseBehavior,
    notification_preference: desktop_preferences::NotificationPreference,
    haptic_preference: desktop_preferences::HapticPreference,
}

fn show_window(app: &AppHandle, label: &str) {
    if let Some(window) = app.get_webview_window(label) {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

#[tauri::command]
fn execute_native_command(app: AppHandle, id: String) -> Result<(), String> {
    app_menu::execute(&app, &id)
}

#[tauri::command]
fn sync_native_command_menu(app: AppHandle, commands: Vec<app_menu::CommandMenuEntry>) {
    app_menu::sync(&app, commands);
}

#[tauri::command]
fn show_main_window(app: AppHandle) {
    show_window(&app, "chat");
}

/// Opens the native folder picker as a window-modal sheet on the calling window.
///
/// Shelling out to `osascript "choose folder"` used to take seconds (process spawn plus
/// Apple-event round trip) and produced a dialog owned by another process, so the webview
/// stayed clickable and a second click spawned a second picker. The native panel opens
/// immediately and blocks its parent window, which makes duplicates impossible.
#[tauri::command]
async fn pick_project_directory(window: tauri::Window) -> Result<Option<String>, String> {
    let (sender, receiver) = std::sync::mpsc::channel();
    window
        .dialog()
        .file()
        .set_parent(&window)
        .pick_folder(move |picked| {
            let _ = sender.send(picked);
        });
    let picked = tauri::async_runtime::spawn_blocking(move || receiver.recv())
        .await
        .map_err(|error| error.to_string())?
        .map_err(|_| "The folder picker closed unexpectedly.".to_string())?;
    let Some(path) = picked else { return Ok(None) };
    let path = path.into_path().map_err(|error| error.to_string())?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

/// Native file picker for a Mini App ZIP archive.
///
/// Mirrors `pick_project_directory`: the native panel blocks its parent window,
/// so a second click cannot spawn a second picker.
#[tauri::command]
async fn pick_miniapp_archive(window: tauri::Window) -> Result<Option<String>, String> {
    let (sender, receiver) = std::sync::mpsc::channel();
    window
        .dialog()
        .file()
        .set_parent(&window)
        .add_filter("Mini App archive", &["zip"])
        .pick_file(move |picked| {
            let _ = sender.send(picked);
        });
    let picked = tauri::async_runtime::spawn_blocking(move || receiver.recv())
        .await
        .map_err(|error| error.to_string())?
        .map_err(|_| "The file picker closed unexpectedly.".to_string())?;
    let Some(path) = picked else { return Ok(None) };
    let path = path.into_path().map_err(|error| error.to_string())?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

/// Largest theme source accepted, in bytes. VSCode theme JSON is normally tens
/// of kilobytes; the cap only exists to reject an unrelated large file picked
/// by mistake before it is read into memory.
const MAX_THEME_FILE_BYTES: u64 = 4 * 1024 * 1024;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ThemeSourceFile {
    file_name: String,
    contents: String,
}

/// Native picker for a VSCode theme JSON file. Returns the raw text so the
/// frontend owns parsing and mapping; the Rust side only guarantees a bounded,
/// readable file.
#[tauri::command]
async fn pick_theme_source_file(window: tauri::Window) -> Result<Option<ThemeSourceFile>, String> {
    let (sender, receiver) = std::sync::mpsc::channel();
    window
        .dialog()
        .file()
        .set_parent(&window)
        .add_filter("VSCode theme", &["json"])
        .pick_file(move |picked| {
            let _ = sender.send(picked);
        });
    let picked = tauri::async_runtime::spawn_blocking(move || receiver.recv())
        .await
        .map_err(|error| error.to_string())?
        .map_err(|_| "The file picker closed unexpectedly.".to_string())?;
    let Some(path) = picked else { return Ok(None) };
    let path = path.into_path().map_err(|error| error.to_string())?;
    let metadata = std::fs::metadata(&path).map_err(|error| error.to_string())?;
    if metadata.len() > MAX_THEME_FILE_BYTES {
        return Err("The selected file is larger than 4 MB.".into());
    }
    let contents = std::fs::read_to_string(&path).map_err(|error| error.to_string())?;
    let file_name = path
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default();
    Ok(Some(ThemeSourceFile { file_name, contents }))
}

fn imported_themes_root(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|directory| directory.join(imported_themes::THEMES_DIR))
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn list_imported_themes(app: AppHandle) -> Result<Vec<imported_themes::ImportedTheme>, String> {
    imported_themes::list(&imported_themes_root(&app)?)
}

#[tauri::command]
fn save_imported_theme(app: AppHandle, theme: imported_themes::ImportedTheme) -> Result<(), String> {
    imported_themes::save(&imported_themes_root(&app)?, &theme)
}

#[tauri::command]
fn delete_imported_theme(app: AppHandle, id: String) -> Result<(), String> {
    imported_themes::delete(&imported_themes_root(&app)?, &id)
}

/// Known editor theme folders, so the UI can offer one-click "open folder"
/// buttons. Only paths already on this list can be opened.
#[tauri::command]
fn list_theme_directories(app: AppHandle) -> Vec<theme_sources::ThemeSourceDirectory> {
    theme_sources::directories(app.path().home_dir().ok())
}

#[tauri::command]
fn open_theme_directory(app: AppHandle, id: String) -> Result<(), String> {
    let directories = theme_sources::directories(app.path().home_dir().ok());
    let directory = theme_sources::find(&directories, &id)
        .ok_or_else(|| "Unknown theme directory.".to_string())?;
    if !directory.has_themes {
        return Err("No themes were found in that folder.".into());
    }
    app.opener()
        .open_path(directory.path.clone(), None::<&str>)
        .map_err(|error| error.to_string())
}

/// Native save file dialog for saving images or exported files from Mini Apps / desktop.
///
/// Uses `tauri-plugin-dialog` native save panel with `set_parent(&window)` so it opens
/// as a window-modal sheet and prevents multiple dialogs.
#[tauri::command]
async fn save_file_dialog(
    window: tauri::Window,
    default_name: String,
    data_base64: String,
) -> Result<Option<String>, String> {
    let (sender, receiver) = std::sync::mpsc::channel();
    let mut builder = window.dialog().file().set_parent(&window);
    if !default_name.is_empty() {
        builder = builder.set_file_name(&default_name);
    }
    if default_name.ends_with(".png") {
        builder = builder.add_filter("PNG Image", &["png"]);
    } else if default_name.ends_with(".jpg") || default_name.ends_with(".jpeg") {
        builder = builder.add_filter("JPEG Image", &["jpg", "jpeg"]);
    } else if default_name.ends_with(".md") {
        builder = builder.add_filter("Markdown", &["md"]);
    } else if default_name.ends_with(".html") {
        builder = builder.add_filter("HTML document", &["html"]);
    } else if default_name.ends_with(".docx") {
        builder = builder.add_filter("Word document", &["docx"]);
    } else if default_name.ends_with(".m4a") {
        builder = builder.add_filter("M4A audio", &["m4a"]);
    }
    builder.save_file(move |picked| {
        let _ = sender.send(picked);
    });
    let picked = tauri::async_runtime::spawn_blocking(move || receiver.recv())
        .await
        .map_err(|error| error.to_string())?
        .map_err(|_| "The save dialog closed unexpectedly.".to_string())?;
    let Some(path) = picked else { return Ok(None) };
    let path = path.into_path().map_err(|error| error.to_string())?;

    let raw_b64 = if let Some(idx) = data_base64.find(";base64,") {
        &data_base64[idx + 8..]
    } else if let Some(idx) = data_base64.find(',') {
        &data_base64[idx + 1..]
    } else {
        &data_base64
    };
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(raw_b64.trim())
        .map_err(|e| format!("Base64 decode failed: {e}"))?;
    std::fs::write(&path, bytes).map_err(|error| error.to_string())?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

#[tauri::command]
fn desktop_status(
    app: AppHandle,
    state: tauri::State<'_, Mutex<DesktopState>>,
) -> Result<DesktopStatus, String> {
    let desktop = state.lock().map_err(|_| "desktop state is unavailable")?;
    let service = desktop
        .service
        .lock()
        .map_err(|_| "service state is unavailable")?
        .clone();
    let launch_at_login = app
        .autolaunch()
        .is_enabled()
        .map_err(|error| error.to_string())?;
    Ok(DesktopStatus {
        service,
        launch_at_login,
        close_behavior: desktop_preferences::load_close_behavior(&desktop_preferences_path(&app)?),
        notification_preference: desktop_preferences::load_notification_preference(&desktop_preferences_path(&app)?),
        haptic_preference: desktop_preferences::load_haptic_preference(&desktop_preferences_path(&app)?),
    })
}

fn desktop_preferences_path(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    app.path()
        .app_config_dir()
        .map(|directory| directory.join(desktop_preferences::PREFERENCES_FILE))
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn set_close_behavior(app: AppHandle, close_behavior: desktop_preferences::CloseBehavior) -> Result<desktop_preferences::CloseBehavior, String> {
    desktop_preferences::save_close_behavior(&desktop_preferences_path(&app)?, close_behavior)?;
    Ok(close_behavior)
}

#[tauri::command]
fn set_haptic_preference(
    app: AppHandle,
    haptic_preference: desktop_preferences::HapticPreference,
) -> Result<desktop_preferences::HapticPreference, String> {
    desktop_preferences::save_haptic_preference(&desktop_preferences_path(&app)?, haptic_preference)?;
    Ok(haptic_preference)
}

#[tauri::command]
fn perform_haptic_feedback() {
    native_feedback::perform_commit();
}

#[tauri::command]
fn set_notification_preference(
    app: AppHandle,
    notification_preference: desktop_preferences::NotificationPreference,
) -> Result<desktop_preferences::NotificationPreference, String> {
    desktop_preferences::save_notification_preference(&desktop_preferences_path(&app)?, notification_preference)?;
    Ok(notification_preference)
}

#[tauri::command]
fn set_login_start(app: AppHandle, enabled: bool) -> Result<bool, String> {
    let autostart = app.autolaunch();
    if enabled {
        autostart.enable().map_err(|error| error.to_string())?;
    } else {
        autostart.disable().map_err(|error| error.to_string())?;
    }
    autostart.is_enabled().map_err(|error| error.to_string())
}

#[tauri::command]
fn restart_service(state: tauri::State<'_, Mutex<DesktopState>>) -> Result<(), String> {
    let desktop = state.lock().map_err(|_| "desktop state is unavailable")?;
    if !matches!(
        desktop.service.lock().map_err(|_| "service state is unavailable")?.ownership,
        Some(ServiceOwnership::Managed)
    ) {
        return Err("Only a desktop-managed service can be restarted here.".into());
    }
    supervisor::request_restart(&desktop.control);
    Ok(())
}

#[tauri::command]
fn desktop_logs(query: supervisor::ServiceLogQuery) -> Result<supervisor::ServiceLogPage, String> {
    supervisor::query_desktop_service_log(query)
}

#[tauri::command]
fn desktop_log_path() -> Result<String, String> {
    supervisor::service_log_path().map(|path| path.to_string_lossy().into_owned())
}

#[tauri::command]
fn open_desktop_log(app: AppHandle) -> Result<(), String> {
    let path = supervisor::service_log_path()?;
    app.opener()
        .open_path(path.to_string_lossy().into_owned(), None::<&str>)
        .map_err(|error| error.to_string())
}

fn validated_external_url(value: &str) -> Result<&str, String> {
    let parsed = Url::parse(value).map_err(|_| "Invalid external URL".to_string())?;
    match parsed.scheme() {
        "http" | "https" => Ok(value),
        _ => Err("Only HTTP and HTTPS links can be opened".into()),
    }
}

#[tauri::command]
fn open_external_url(app: AppHandle, url: String) -> Result<(), String> {
    let safe_url = validated_external_url(&url)?;
    app.opener()
        .open_url(safe_url, None::<&str>)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn check_app_translocation() -> Result<bool, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    Ok(exe.to_string_lossy().contains("AppTranslocation"))
}

#[tauri::command]
fn relaunch_desktop_for_update(
    app: AppHandle,
    state: tauri::State<'_, Mutex<DesktopState>>,
) -> Result<(), String> {
    let control = state
        .lock()
        .ok()
        .and_then(|desktop| desktop.control.lock().ok().and_then(|c| c.clone()));
    if let Some(control) = control {
        supervisor::stop_sender_and_wait(control, Duration::from_secs(5));
    }
    app.restart();
}

fn close_to_hide_window_labels() -> [&'static str; 1] {
    ["chat"]
}

fn configure_window_close_behavior(app: &tauri::App) {
    for label in close_to_hide_window_labels() {
        let Some(window) = app.get_webview_window(label) else {
            continue;
        };
        let app_handle = app.handle().clone();
        let window_handle = window.clone();
        window.on_window_event(move |window_event| {
            if let WindowEvent::CloseRequested { api, .. } = window_event {
                api.prevent_close();
                let behavior = desktop_preferences_path(&app_handle)
                    .map(|path| desktop_preferences::load_close_behavior(&path))
                    .unwrap_or(desktop_preferences::CloseBehavior::Background);
                if behavior == desktop_preferences::CloseBehavior::Background {
                    let _ = window_handle.hide();
                } else {
                    app_handle.exit(0);
                }
            }
        });
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Loopback must never traverse a system proxy. VPN tools set a macOS-wide
    // HTTP proxy; hyper-util reads the proxy host/port from System Configuration
    // but ignores the exceptions list, so every desktop API call to the sidecar
    // was routed through the proxy and intermittently black-holed (pitfall #82).
    // NO_PROXY/no_proxy is read first and the system config never overrides it. Must run
    // before any reqwest client (HTTP plugin, protocol handlers) is built.
    // Set both cases because hyper-util/reqwest prefers lowercase `no_proxy` if present.
    std::env::set_var("NO_PROXY", "localhost,127.0.0.1,::1");
    std::env::set_var("no_proxy", "localhost,127.0.0.1,::1");
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_window(app, "chat");
        }))
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--background"]),
        ))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(Mutex::new(DesktopState::default()))
        .manage(audio::AudioState::default())
        .manage(audio::MeetingCaptureState::default())
        .manage(std::sync::Mutex::new(caption_window::CaptionPayload::default()))
        // Mini App UIs load from this fixed origin so the CSP can name it, even
        // though the service port is only known at runtime. The upstream comes
        // from supervisor state, never from the iframe.
        .register_asynchronous_uri_scheme_protocol("molibot-miniapp", |app, request, responder| {
            let endpoint = app
                .app_handle()
                .try_state::<Mutex<DesktopState>>()
                .and_then(|state| state.lock().ok().and_then(|desktop| {
                    desktop.service.lock().ok().and_then(|service| service.endpoint.clone())
                }));
            miniapp_protocol::handle(request, endpoint, responder);
        })
        // Artifact Panel HTML previews load from this fixed origin on the same
        // pattern as Mini Apps: the CSP names `molibot-artifact:`, the transport
        // forwards to the runtime port, and the server gates on a marker header.
        .register_asynchronous_uri_scheme_protocol("molibot-artifact", |app, request, responder| {
            let endpoint = app
                .app_handle()
                .try_state::<Mutex<DesktopState>>()
                .and_then(|state| state.lock().ok().and_then(|desktop| {
                    desktop.service.lock().ok().and_then(|service| service.endpoint.clone())
                }));
            artifact_protocol::handle(request, endpoint, responder);
        })
        // Installable plugins get the same fixed-origin containment as Mini
        // Apps. The protocol exposes only `/plugins/<id>/ui/*` and never grants
        // the WebView wildcard access to arbitrary localhost frames.
        .register_asynchronous_uri_scheme_protocol("molibot-plugin", |app, request, responder| {
            let endpoint = app
                .app_handle()
                .try_state::<Mutex<DesktopState>>()
                .and_then(|state| state.lock().ok().and_then(|desktop| {
                    desktop.service.lock().ok().and_then(|service| service.endpoint.clone())
                }));
            plugin_protocol::handle(request, endpoint, responder);
        })
        .invoke_handler(tauri::generate_handler![
            app_logo::get_app_logo,
            app_logo::set_app_logo,
            execute_native_command,
            sync_native_command_menu,
            show_main_window,
            pick_project_directory,
            pick_miniapp_archive,
            pick_theme_source_file,
            list_imported_themes,
            save_imported_theme,
            delete_imported_theme,
            list_theme_directories,
            open_theme_directory,
            save_file_dialog,
            desktop_status,
            set_login_start,
            set_close_behavior,
            perform_haptic_feedback,
            set_haptic_preference,
            set_notification_preference,
            restart_service,
            desktop_logs,
            desktop_log_path,
            open_desktop_log,
            open_external_url,
            check_app_translocation,
            relaunch_desktop_for_update,
            audio::start_recording,
            audio::stop_recording,
            audio::cancel_recording,
            audio::start_meeting_capture,
            audio::meeting_capture_status,
            audio::pause_meeting_capture,
            audio::resume_meeting_capture,
            audio::next_meeting_capture_chunk,
            audio::acknowledge_meeting_capture_chunk,
            audio::stop_meeting_capture,
            audio::close_meeting_capture,
            caption_window::caption_window_show,
            caption_window::caption_window_hide,
            caption_window::caption_window_state,
            computer_use::computer_use_frontmost
        ])
        .setup(|app| {
            app_menu::install(app)?;
            configure_window_close_behavior(app);
            let app_handle = app.handle().clone();
            if let Ok(state) = app.state::<Mutex<DesktopState>>().lock() {
                let status = state.service.clone();
                let control = supervisor::initialize(app_handle, status);
                if let Ok(mut current) = state.control.lock() {
                    *current = Some(control);
                }
            }
            Ok(())
        });

    builder
        .build(tauri::generate_context!())
        .expect("failed to build Molibot desktop host")
        .run(|app, event| {
            if let RunEvent::Ready = event {
                if let Err(error) = app_logo::restore(app) {
                    eprintln!("Application logo restore failed: {error}");
                }
            }
            if let RunEvent::Reopen { .. } = event {
                show_window(app, "chat");
            }
            if let RunEvent::ExitRequested { api, .. } = event {
                let mut control = None;
                if let Ok(state) = app.state::<Mutex<DesktopState>>().lock() {
                    if state.exit_after_stop.load(Ordering::SeqCst) {
                        return;
                    }
                    if state.control.lock().is_ok_and(|control| control.is_some()) {
                        api.prevent_exit();
                        if !state.exit_after_stop.swap(true, Ordering::SeqCst) {
                            control = state.control.lock().ok().and_then(|value| value.clone());
                        }
                    }
                }
                if let Some(control) = control {
                    supervisor::stop_sender_and_wait(control, Duration::from_secs(5));
                    app.exit(0);
                }
            }
        });
}

#[cfg(test)]
mod window_close_tests {
    use super::{close_to_hide_window_labels, validated_external_url};

    #[test]
    fn close_to_hide_covers_chat_window() {
        assert_eq!(close_to_hide_window_labels(), ["chat"]);
    }

    #[test]
    fn external_url_validation_allows_web_links_only() {
        assert!(validated_external_url("https://example.com/oauth").is_ok());
        assert!(validated_external_url("http://localhost:1455/auth/callback").is_ok());
        assert!(validated_external_url("file:///tmp/secret").is_err());
        assert!(validated_external_url("javascript:alert(1)").is_err());
    }
}
