//! Floating always-on-top live caption window owned by the desktop host.
//!
//! Mini Apps request caption updates through the host capability bridge; they
//! never open windows or touch native APIs themselves. This module keeps the
//! latest bounded caption payload, lazily creates a transparent bottom-center
//! window, and broadcasts updates to it.

use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

const CAPTION_WINDOW_LABEL: &str = "captions";
const CAPTION_WINDOW_WIDTH: f64 = 760.0;
const CAPTION_WINDOW_HEIGHT: f64 = 156.0;
const MAX_CAPTION_LINES: usize = 4;

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CaptionLine {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub speaker: Option<String>,
    pub text: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub translation: Option<String>,
}

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptionPayload {
    pub visible: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    pub lines: Vec<CaptionLine>,
}

fn clipped(value: &str, max_chars: usize) -> String {
    value.trim().chars().take(max_chars).collect()
}

fn sanitize_line(line: CaptionLine) -> Option<CaptionLine> {
    let text = clipped(&line.text, 600);
    if text.is_empty() {
        return None;
    }
    let speaker = line
        .speaker
        .and_then(|value| Some(clipped(&value, 80)))
        .filter(|value| !value.is_empty());
    let translation = line
        .translation
        .and_then(|value| Some(clipped(&value, 600)))
        .filter(|value| !value.is_empty());
    Some(CaptionLine {
        speaker,
        text,
        translation,
    })
}

fn sanitize_payload(title: Option<String>, lines: Vec<CaptionLine>) -> Result<CaptionPayload, String> {
    if lines.is_empty() || lines.len() > MAX_CAPTION_LINES {
        return Err("Live captions need between 1 and 4 lines.".into());
    }
    let lines: Vec<CaptionLine> = lines.into_iter().filter_map(sanitize_line).collect();
    if lines.is_empty() {
        return Err("Live captions need at least one non-empty line.".into());
    }
    Ok(CaptionPayload {
        visible: true,
        title: title
            .and_then(|value| Some(clipped(&value, 120)))
            .filter(|value| !value.is_empty()),
        lines,
    })
}

fn ensure_caption_window(app: &AppHandle) -> Result<tauri::WebviewWindow, String> {
    if let Some(window) = app.get_webview_window(CAPTION_WINDOW_LABEL) {
        return Ok(window);
    }
    let window = WebviewWindowBuilder::new(
        app,
        CAPTION_WINDOW_LABEL,
        WebviewUrl::App("index.html?window=captions".into()),
    )
    .title("Live Captions")
    .inner_size(CAPTION_WINDOW_WIDTH, CAPTION_WINDOW_HEIGHT)
    .min_inner_size(420.0, 110.0)
    .resizable(true)
    .maximizable(false)
    .minimizable(false)
    .decorations(false)
    .transparent(true)
    .always_on_top(true)
    .focused(false)
    .visible(false)
    .build()
    .map_err(|error| format!("caption window unavailable: {error}"))?;
    if let Ok(Some(monitor)) = window.primary_monitor() {
        let size = monitor.size();
        let scale = monitor.scale_factor();
        let logical_width = size.width as f64 / scale;
        let logical_height = size.height as f64 / scale;
        let x = ((logical_width - CAPTION_WINDOW_WIDTH) / 2.0).max(0.0);
        let y = (logical_height - CAPTION_WINDOW_HEIGHT - 72.0).max(0.0);
        let _ = window.set_position(tauri::PhysicalPosition::new(
            (x * scale) as i32,
            (y * scale) as i32,
        ));
    }
    Ok(window)
}

#[tauri::command]
pub fn caption_window_show(
    app: AppHandle,
    state: tauri::State<'_, Mutex<CaptionPayload>>,
    title: Option<String>,
    lines: Vec<CaptionLine>,
) -> Result<(), String> {
    let payload = sanitize_payload(title, lines)?;
    {
        let mut current = state
            .lock()
            .map_err(|_| "caption state is unavailable".to_string())?;
        *current = payload.clone();
    }
    let window = ensure_caption_window(&app)?;
    window
        .emit("captions-update", &payload)
        .map_err(|error| format!("caption update failed: {error}"))?;
    window
        .show()
        .map_err(|error| format!("caption window could not be shown: {error}"))
}

#[tauri::command]
pub fn caption_window_hide(
    app: AppHandle,
    state: tauri::State<'_, Mutex<CaptionPayload>>,
) -> Result<(), String> {
    let payload = {
        let mut current = state
            .lock()
            .map_err(|_| "caption state is unavailable".to_string())?;
        *current = CaptionPayload::default();
        current.clone()
    };
    if let Some(window) = app.get_webview_window(CAPTION_WINDOW_LABEL) {
        let _ = window.emit("captions-update", &payload);
        window
            .hide()
            .map_err(|error| format!("caption window could not be hidden: {error}"))?;
    }
    Ok(())
}

#[tauri::command]
pub fn caption_window_state(
    state: tauri::State<'_, Mutex<CaptionPayload>>,
) -> Result<CaptionPayload, String> {
    let current = state
        .lock()
        .map_err(|_| "caption state is unavailable".to_string())?;
    Ok(current.clone())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizes_and_bounds_caption_payloads() {
        let payload = sanitize_payload(
            Some("  Weekly sync  ".into()),
            vec![CaptionLine {
                speaker: Some(" Alice ".into()),
                text: " Hello everyone ".into(),
                translation: Some(" 大家好 ".into()),
            }],
        )
        .expect("valid captions");
        assert_eq!(payload.title.as_deref(), Some("Weekly sync"));
        assert_eq!(payload.lines[0].speaker.as_deref(), Some("Alice"));
        assert_eq!(payload.lines[0].text, "Hello everyone");
        assert_eq!(payload.lines[0].translation.as_deref(), Some("大家好"));

        assert!(sanitize_payload(None, vec![]).is_err());
        assert!(sanitize_payload(
            None,
            (0..=MAX_CAPTION_LINES)
                .map(|index| CaptionLine {
                    speaker: None,
                    text: format!("line {index}"),
                    translation: None,
                })
                .collect()
        )
        .is_err());
        assert!(sanitize_payload(
            None,
            vec![CaptionLine {
                speaker: None,
                text: "   ".into(),
                translation: None
            }]
        )
        .is_err());
    }
}
