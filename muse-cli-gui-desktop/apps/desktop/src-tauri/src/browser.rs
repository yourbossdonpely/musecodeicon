//! The embedded browser pane: a second, native webview living inside the main
//! window over the files panel, so browsed pages are real pages — no iframe,
//! no X-Frame-Options refusals. One pane is shared by every thread; showing it
//! for a thread navigates to that thread's page.
//!
//! The multiwebview API sits behind Tauri's `unstable` feature, so everything
//! browser-shaped stays in this module: a Tauri upgrade touches one file.
//! Cargo.lock pins tauri itself; re-check this module after any `cargo update`
//! of tauri.

use std::collections::HashMap;
use std::sync::{atomic::{AtomicU64, Ordering}, mpsc, Arc, Mutex};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, State, Url, Webview, WebviewUrl};

/// The label of the one browser pane, and the events it reports to the UI.
pub const BROWSER_LABEL: &str = "browser-pane";
pub const BROWSER_NAVIGATED: &str = "browser://navigated";
pub const BROWSER_LOADED: &str = "browser://loaded";
pub const BROWSER_TITLE: &str = "browser://title";
pub const BROWSER_NEW_WINDOW: &str = "browser://new-window";
pub const BROWSER_DOWNLOAD: &str = "browser://download";

/// Download ids handed to the UI so a finished save can be revealed by number, never by path.
static DOWNLOAD_SEQ: AtomicU64 = AtomicU64::new(1);

/// How long a page snapshot or console read may take before the command fails.
const EVAL_TIMEOUT: Duration = Duration::from_secs(10);

/// A pane rectangle in logical pixels, as the UI measures it.
#[derive(Clone, Copy, Debug, Default, Deserialize, Serialize, PartialEq)]
pub struct PaneRect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// The pane's last rectangle and whether it is currently shown.
pub struct BrowserState {
    rect: Mutex<PaneRect>,
    visible: Mutex<bool>,
    /// In-flight and finished downloads by id: the requested URL and where the engine saved it.
    downloads: Arc<Mutex<HashMap<u64, (String, String)>>>,
}

impl Default for BrowserState {
    fn default() -> Self {
        Self {
            rect: Mutex::new(PaneRect::default()),
            visible: Mutex::new(false),
            downloads: Arc::new(Mutex::new(HashMap::new())),
        }
    }
}

/// What the pane reports about itself for the UI to sync to.
#[derive(Serialize)]
pub struct BrowserStatus {
    pub url: Option<String>,
    pub visible: bool,
}

#[derive(Serialize, Clone)]
struct BrowserEvent {
    url: String,
}

#[derive(Serialize, Clone)]
struct BrowserTitle {
    title: String,
}

/// One download lifecycle report for the UI's download list.
#[derive(Serialize, Clone)]
struct BrowserDownloadEvent {
    id: u64,
    phase: String,
    url: String,
    destination: String,
    success: Option<bool>,
}

/// Only web pages load in the pane: no files, scripts, data URLs or app schemes.
pub fn parse_browser_url(raw: &str) -> Result<Url, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("A URL is required.".to_string());
    }
    let url = trimmed.parse::<Url>().map_err(|_| format!("That is not a URL: {trimmed}"))?;
    match url.scheme() {
        "http" | "https" => Ok(url),
        scheme => Err(format!("The browser pane does not open {scheme} pages.")),
    }
}

/// Negative origins and sub-pixel sizes collapse to a hidden zero pane.
pub fn sanitize_rect(rect: PaneRect) -> PaneRect {
    PaneRect {
        x: rect.x.max(0.0),
        y: rect.y.max(0.0),
        width: rect.width.max(0.0),
        height: rect.height.max(0.0),
    }
}

fn apply_rect(pane: &Webview, rect: PaneRect) -> Result<(), String> {
    let rect = sanitize_rect(rect);
    pane.set_position(LogicalPosition::new(rect.x, rect.y))
        .map_err(|e| format!("Could not place the browser pane: {e}"))?;
    pane.set_size(LogicalSize::new(rect.width, rect.height))
        .map_err(|e| format!("Could not size the browser pane: {e}"))?;
    Ok(())
}

fn pane_of(app: &AppHandle) -> Result<Webview, String> {
    app.get_webview(BROWSER_LABEL)
        .ok_or_else(|| "The browser pane is not open.".to_string())
}

/// Records console calls and uncaught errors in a ring buffer the UI can read.
/// Injected by the engine, so a page's own Content-Security-Policy cannot block it.
const HOOK_SCRIPT: &str = r#"(function () {
  if (window.__mci_console) return;
  var buffer = [];
  window.__mci_console = buffer;
  function stash(level, text) {
    try {
      buffer.push({ level: level, text: String(text).slice(0, 2000) });
      if (buffer.length > 200) buffer.shift();
    } catch (e) {}
  }
  ["log", "warn", "error"].forEach(function (level) {
    try {
      var original = console[level].bind(console);
      console[level] = function () {
        stash(level, Array.prototype.map.call(arguments, function (a) {
          try { return typeof a === "string" ? a : JSON.stringify(a); }
          catch (e) { return String(a); }
        }).join(" "));
        return original.apply(null, arguments);
      };
    } catch (e) {}
  });
  window.addEventListener("error", function (event) {
    stash("error", (event && event.message) || "Uncaught error");
  });
})();"#;

/// Reads a page back as JSON: its address, title, headings, links, buttons and text.
const SNAPSHOT_SCRIPT: &str = r#"(() => {
  const words = (value, n) => (value || "").replace(/\s+/g, " ").trim().slice(0, n);
  const textOf = (el, n) => words(el.innerText, n);
  const many = (sel, n, m) => [...document.querySelectorAll(sel)].slice(0, m).map((el) => textOf(el, n)).filter(Boolean);
  return JSON.stringify({
    url: location.href,
    title: document.title || "",
    headings: many("h1, h2, h3", 160, 30),
    links: [...document.querySelectorAll("a[href]")].slice(0, 60).map((a) => ({ text: textOf(a, 120), href: a.href })),
    buttons: many("button, [role=button], input[type=submit]", 80, 40),
    text: document.body ? textOf(document.body, 6000) : "",
  });
})()"#;

const CONSOLE_SCRIPT: &str = "JSON.stringify(window.__mci_console || [])";

/// Empties the ring in place: the hook keeps the same array, so recording continues after a clear.
const CONSOLE_CLEAR_SCRIPT: &str = "JSON.stringify(window.__mci_console ? (window.__mci_console.length = 0, 'cleared') : 'unavailable')";

/// Runs `script` in the pane and answers with its value, parsed past the engine's own quoting.
async fn eval_text(pane: Webview, script: &'static str) -> Result<String, String> {
    let (tx, rx) = mpsc::channel();
    pane.eval_with_callback(script, move |value| {
        let _ = tx.send(value);
    })
    .map_err(|e| format!("The page did not answer: {e}"))?;
    let raw = tauri::async_runtime::spawn_blocking(move || rx.recv_timeout(EVAL_TIMEOUT))
        .await
        .map_err(|e| format!("The page did not answer: {e}"))?
        .map_err(|_| "The page took too long to answer.".to_string())?;
    Ok(unwrap_eval_result(&raw))
}

/// Engines answer with the value JSON-encoded, so a script returning a string arrives
/// double-encoded; anything else (older engines answer raw) passes through untouched.
pub fn unwrap_eval_result(raw: &str) -> String {
    if let Ok(inner) = serde_json::from_str::<String>(raw) {
        return inner;
    }
    raw.to_string()
}

fn emit_navigation(app: &AppHandle, event: &str, url: &Url) {
    let _ = app.emit(event, BrowserEvent { url: url.to_string() });
}

/// Creates the pane; the caller reuses an existing one instead of calling this.
fn ensure_pane(
    app: &AppHandle,
    initial: &Url,
    rect: PaneRect,
    downloads: Arc<Mutex<HashMap<u64, (String, String)>>>,
) -> Result<Webview, String> {
    let window = app
        .get_window("main")
        .ok_or_else(|| "The main window is not open.".to_string())?;
    let navigated = app.clone();
    let loaded = app.clone();
    let titled = app.clone();
    let new_window = app.clone();
    let download_app = app.clone();
    let pane = window
        .add_child(
            tauri::webview::WebviewBuilder::new(BROWSER_LABEL, WebviewUrl::External(initial.clone()))
                .initialization_script(HOOK_SCRIPT)
                .on_navigation(move |url| {
                    emit_navigation(&navigated, BROWSER_NAVIGATED, url);
                    true
                })
                .on_page_load(move |_, payload| {
                    if payload.event() == tauri::webview::PageLoadEvent::Finished {
                        emit_navigation(&loaded, BROWSER_LOADED, payload.url());
                    }
                })
                .on_document_title_changed(move |_, title| {
                    let _ = titled.emit(BROWSER_TITLE, BrowserTitle { title });
                })
                .on_new_window(move |url, _| {
                    // A link that would open a window opens a tab in this pane instead; the
                    // UI owns tab state, so the shell just reports the URL and denies the window.
                    emit_navigation(&new_window, BROWSER_NEW_WINDOW, &url);
                    tauri::webview::NewWindowResponse::Deny
                })
                .on_download(move |_, event| {
                    match event {
                        tauri::webview::DownloadEvent::Requested { url, destination } => {
                            let id = DOWNLOAD_SEQ.fetch_add(1, Ordering::Relaxed);
                            let destination_text = destination.to_string_lossy().into_owned();
                            if let Ok(mut map) = downloads.lock() {
                                map.insert(id, (url.to_string(), destination_text.clone()));
                            }
                            let _ = download_app.emit(
                                BROWSER_DOWNLOAD,
                                BrowserDownloadEvent {
                                    id,
                                    phase: "requested".to_string(),
                                    url: url.to_string(),
                                    destination: destination_text,
                                    success: None,
                                },
                            );
                            true
                        }
                        tauri::webview::DownloadEvent::Finished { url, path, success } => {
                            let hit = downloads.lock().ok().and_then(|mut map| {
                                let found = map.iter().find(|(_, (u, _))| *u == url.to_string()).map(|(id, _)| *id);
                                found.and_then(|id| map.remove(&id).map(|value| (id, value)))
                            });
                            let (id, stored) = match &hit {
                                Some((id, (_, destination))) => (*id, destination.clone()),
                                None => (0, String::new()),
                            };
                            let destination_text = path
                                .as_ref()
                                .map(|value| value.to_string_lossy().into_owned())
                                .unwrap_or(stored);
                            if let Ok(mut map) = downloads.lock() {
                                map.insert(id, (url.to_string(), destination_text.clone()));
                            }
                            let _ = download_app.emit(
                                BROWSER_DOWNLOAD,
                                BrowserDownloadEvent {
                                    id,
                                    phase: "finished".to_string(),
                                    url: url.to_string(),
                                    destination: destination_text,
                                    success: Some(success),
                                },
                            );
                            true
                        }
                        _ => true,
                    }
                }),
            LogicalPosition::new(rect.x, rect.y),
            LogicalSize::new(rect.width, rect.height),
        )
        .map_err(|e| format!("Could not open the browser pane: {e}"))?;
    Ok(pane)
}

/// Shows the pane at `rect`, navigating to `url` when one is given. Answers with the live URL.
#[tauri::command]
pub async fn browser_show(
    app: AppHandle,
    state: State<'_, BrowserState>,
    url: Option<String>,
    rect: PaneRect,
) -> Result<Option<String>, String> {
    let rect = sanitize_rect(rect);
    let target = url.map(|raw| parse_browser_url(&raw)).transpose()?;
    let pane = match app.get_webview(BROWSER_LABEL) {
        Some(existing) => {
            apply_rect(&existing, rect)?;
            // A reused pane keeps its page unless the show names another one.
            if let Some(target) = &target {
                if existing.url().map(|current| current != *target).unwrap_or(true) {
                    existing.navigate(target.clone()).map_err(|e| format!("Could not open that page: {e}"))?;
                }
            }
            existing
        }
        None => {
            let initial = target.clone().unwrap_or(Url::parse("about:blank").map_err(|e| format!("Could not open the browser pane: {e}"))?);
            ensure_pane(&app, &initial, rect, state.downloads.clone())?
        }
    };
    pane.show().map_err(|e| format!("Could not show the browser pane: {e}"))?;
    if let Ok(mut slot) = state.rect.lock() {
        *slot = rect;
    }
    if let Ok(mut slot) = state.visible.lock() {
        *slot = true;
    }
    // Answer the page the show asked for: navigation commits after this returns,
    // so reading the live URL here would race it (usually about:blank on first show).
    let answer = target.map(|url| url.to_string()).or_else(|| pane.url().map(|url| url.to_string()).ok());
    Ok(answer)
}

/// Hides the pane; its page and history wait for the next show.
#[tauri::command]
pub fn browser_hide(app: AppHandle, state: State<'_, BrowserState>) -> Result<(), String> {
    if let Some(pane) = app.get_webview(BROWSER_LABEL) {
        pane.hide().map_err(|e| format!("Could not hide the browser pane: {e}"))?;
    }
    if let Ok(mut slot) = state.visible.lock() {
        *slot = false;
    }
    Ok(())
}

/// Loads `url` in the open pane.
#[tauri::command]
pub fn browser_navigate(app: AppHandle, url: String) -> Result<(), String> {
    let pane = pane_of(&app)?;
    let target = parse_browser_url(&url)?;
    pane.navigate(target).map_err(|e| format!("Could not open that page: {e}"))?;
    Ok(())
}

/// History steps run as page script: Tauri exposes no back/forward of its own.
#[tauri::command]
pub fn browser_back(app: AppHandle) -> Result<(), String> {
    pane_of(&app)?
        .eval("history.back()")
        .map_err(|e| format!("Could not go back: {e}"))?;
    Ok(())
}

/// History steps run as page script: Tauri exposes no back/forward of its own.
#[tauri::command]
pub fn browser_forward(app: AppHandle) -> Result<(), String> {
    pane_of(&app)?
        .eval("history.forward()")
        .map_err(|e| format!("Could not go forward: {e}"))?;
    Ok(())
}

/// Reloads the pane's page.
#[tauri::command]
pub fn browser_reload(app: AppHandle) -> Result<(), String> {
    pane_of(&app)?
        .reload()
        .map_err(|e| format!("Could not reload that page: {e}"))?;
    Ok(())
}

/// Moves the pane to the UI's measured rectangle; remembered while hidden too.
#[tauri::command]
pub fn browser_rect(app: AppHandle, state: State<'_, BrowserState>, rect: PaneRect) -> Result<(), String> {
    let rect = sanitize_rect(rect);
    if let Some(pane) = app.get_webview(BROWSER_LABEL) {
        apply_rect(&pane, rect)?;
    }
    if let Ok(mut slot) = state.rect.lock() {
        *slot = rect;
    }
    Ok(())
}

/// The live URL and visibility, for the UI to sync to.
#[tauri::command]
pub fn browser_state(app: AppHandle, state: State<'_, BrowserState>) -> Result<BrowserStatus, String> {
    let url = app.get_webview(BROWSER_LABEL).and_then(|pane| pane.url().ok()).map(|url| url.to_string());
    let visible = state.visible.lock().map(|slot| *slot).unwrap_or(false);
    Ok(BrowserStatus { url, visible })
}

/// Reads the page back as a JSON snapshot: address, title, headings, links, buttons, text.
#[tauri::command]
pub async fn browser_snapshot(app: AppHandle) -> Result<String, String> {
    let pane = pane_of(&app)?;
    eval_text(pane, SNAPSHOT_SCRIPT).await
}

/// Reads the console and error ring the hook script records, as JSON.
#[tauri::command]
pub async fn browser_console(app: AppHandle) -> Result<String, String> {
    let pane = pane_of(&app)?;
    eval_text(pane, CONSOLE_SCRIPT).await
}

/// Empties the console ring; the drawer calls this for its Clear button.
#[tauri::command]
pub async fn browser_console_clear(app: AppHandle) -> Result<String, String> {
    let pane = pane_of(&app)?;
    eval_text(pane, CONSOLE_CLEAR_SCRIPT).await
}

/// Shows a finished download in the file manager. The UI passes the id from the download
/// event, never a path, so this cannot be aimed at arbitrary files.
#[tauri::command]
pub fn browser_reveal_download(state: State<'_, BrowserState>, id: u64) -> Result<(), String> {
    let path = state
        .downloads
        .lock()
        .map_err(|_| "Downloads are unavailable.".to_string())?
        .get(&id)
        .map(|(_, destination)| destination.clone())
        .ok_or_else(|| "That download is no longer listed.".to_string())?;
    reveal_download_path(&path)
}

#[cfg(windows)]
fn reveal_download_path(path: &str) -> Result<(), String> {
    std::process::Command::new("explorer")
        .arg(format!("/select,{path}"))
        .spawn()
        .map(|_| ())
        .map_err(|error| format!("Could not open Explorer: {error}"))
}

#[cfg(target_os = "macos")]
fn reveal_download_path(path: &str) -> Result<(), String> {
    std::process::Command::new("open")
        .args(["-R", path])
        .spawn()
        .map(|_| ())
        .map_err(|error| format!("Could not open Finder: {error}"))
}

#[cfg(not(any(windows, target_os = "macos")))]
fn reveal_download_path(path: &str) -> Result<(), String> {
    let parent = std::path::Path::new(path).parent().map(|dir| dir.to_path_buf());
    let target = parent.unwrap_or_else(|| std::path::PathBuf::from(path));
    std::process::Command::new("xdg-open")
        .arg(&target)
        .spawn()
        .map(|_| ())
        .map_err(|error| format!("Could not open the file manager: {error}"))
}

/// Captures the pane as a PNG data URL. Windows only: elsewhere the engines offer no shot API.
#[tauri::command]
pub fn browser_screenshot(app: AppHandle, state: State<'_, BrowserState>) -> Result<String, String> {
    screenshot::capture(&app, state.rect.lock().map(|slot| *slot).unwrap_or_default())
}

#[cfg(windows)]
mod screenshot {
    use super::PaneRect;
    use base64::Engine as _;
    use std::io::Cursor;
    use tauri::{AppHandle, Manager};
    use windows::Win32::Graphics::Gdi::{
        BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC, GetDIBits, ReleaseDC, SelectObject,
        BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, HBITMAP, HDC, SRCCOPY,
    };

    /// Blits the pane's screen rectangle and answers with a PNG data URL. The window must be
    /// visible and on top, as it always is when the user acts; a WebView2 surface neither paints
    /// for PrintWindow nor shows through anything covering it.
    pub fn capture(app: &AppHandle, rect: PaneRect) -> Result<String, String> {
        let window = app
            .get_window("main")
            .ok_or_else(|| "The main window is not open.".to_string())?;
        let scale = window.scale_factor().unwrap_or(1.0).max(0.5);
        let origin = window.inner_position().map_err(|e| format!("Could not capture the page: {e}"))?;
        let width = (rect.width * scale).round() as i32;
        let height = (rect.height * scale).round() as i32;
        if width < 2 || height < 2 {
            return Err("The browser pane has no size to capture.".to_string());
        }
        let x = origin.x + (rect.x * scale).round() as i32;
        let y = origin.y + (rect.y * scale).round() as i32;
        unsafe {
            let screen = GetDC(None);
            if screen.is_invalid() {
                return Err("Could not capture the page.".to_string());
            }
            let capture = Capture::take(screen, x, y, width, height);
            ReleaseDC(None, screen);
            let pixels = capture?;
            let bitmap = image::RgbaImage::from_raw(width as u32, height as u32, pixels)
                .ok_or_else(|| "Could not capture the page.".to_string())?;
            let mut png = Vec::new();
            image::DynamicImage::ImageRgba8(bitmap)
                .write_to(&mut Cursor::new(&mut png), image::ImageFormat::Png)
                .map_err(|e| format!("Could not capture the page: {e}"))?;
            Ok(format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(&png)))
        }
    }

    /// A screen blit that frees every GDI handle it takes, even on failure.
    struct Capture {
        dc: HDC,
        bitmap: HBITMAP,
        previous: windows::Win32::Graphics::Gdi::HGDIOBJ,
    }

    impl Capture {
        unsafe fn take(screen: HDC, x: i32, y: i32, width: i32, height: i32) -> Result<Vec<u8>, String> {
            let dc = CreateCompatibleDC(Some(screen));
            if dc.is_invalid() {
                return Err("Could not capture the page.".to_string());
            }
            let mut capture = Capture { dc, bitmap: HBITMAP::default(), previous: Default::default() };
            let bitmap = CreateCompatibleBitmap(screen, width, height);
            if bitmap.is_invalid() {
                return Err("Could not capture the page.".to_string());
            }
            capture.bitmap = bitmap;
            capture.previous = SelectObject(dc, bitmap.into());
            if BitBlt(dc, 0, 0, width, height, Some(screen), x, y, SRCCOPY).is_err() {
                return Err("Could not capture the page.".to_string());
            }
            let info = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: width,
                    // Top-down rows, so the bytes land in image order.
                    biHeight: -height,
                    biPlanes: 1,
                    biBitCount: 32,
                    biCompression: BI_RGB.0,
                    ..Default::default()
                },
                ..Default::default()
            };
            let mut pixels = vec![0u8; (width * height * 4) as usize];
            let rows = GetDIBits(dc, bitmap, 0, height as u32, Some(pixels.as_mut_ptr() as *mut _), &info as *const _ as *mut _, DIB_RGB_COLORS);
            if rows == 0 {
                return Err("Could not capture the page.".to_string());
            }
            // Pixels arrive BGRA; the PNG writer wants RGBA.
            for pixel in pixels.chunks_exact_mut(4) {
                pixel.swap(0, 2);
            }
            Ok(pixels)
        }
    }

    impl Drop for Capture {
        fn drop(&mut self) {
            unsafe {
                if !self.previous.is_invalid() {
                    SelectObject(self.dc, self.previous);
                }
                if !self.bitmap.is_invalid() {
                    let _ = DeleteObject(self.bitmap.into());
                }
                if !self.dc.is_invalid() {
                    let _ = DeleteDC(self.dc);
                }
            }
        }
    }
}

#[cfg(not(windows))]
mod screenshot {
    use super::PaneRect;
    use tauri::AppHandle;

    pub fn capture(_app: &AppHandle, _rect: PaneRect) -> Result<String, String> {
        Err("Screenshots of the browser pane are Windows-only for now.".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::{parse_browser_url, sanitize_rect, unwrap_eval_result, PaneRect};

    #[test]
    fn loads_only_web_pages() {
        assert_eq!(parse_browser_url("https://example.com/a").unwrap().as_str(), "https://example.com/a");
        assert_eq!(parse_browser_url("  http://localhost:5174/  ").unwrap().as_str(), "http://localhost:5174/");
        assert!(parse_browser_url("").is_err(), "blank is refused");
        assert!(parse_browser_url("not a url").is_err(), "bare words are refused");
        assert!(parse_browser_url("file:///etc/passwd").is_err(), "files stay out");
        assert!(parse_browser_url("javascript:alert(1)").is_err(), "scripts stay out");
        assert!(parse_browser_url("data:text/html,hi").is_err(), "data URLs stay out");
        assert!(parse_browser_url("tauri://localhost/").is_err(), "app schemes stay out");
    }

    #[test]
    fn clamps_pane_rectangles() {
        assert_eq!(
            sanitize_rect(PaneRect { x: 10.0, y: 20.0, width: 300.0, height: 200.0 }),
            PaneRect { x: 10.0, y: 20.0, width: 300.0, height: 200.0 }
        );
        assert_eq!(
            sanitize_rect(PaneRect { x: -5.0, y: -8.0, width: -1.0, height: -2.0 }),
            PaneRect { x: 0.0, y: 0.0, width: 0.0, height: 0.0 },
            "a nonsense rect collapses instead of placing the pane off-window"
        );
    }

    #[test]
    fn unwraps_double_encoded_eval_answers() {
        assert_eq!(unwrap_eval_result("\"{\\\"url\\\":\\\"https://x\\\"}\""), "{\"url\":\"https://x\"}");
        assert_eq!(unwrap_eval_result("[]"), "[]", "raw answers pass through");
        assert_eq!(unwrap_eval_result(""), "", "empty answers pass through");
    }

    #[test]
    fn hook_and_snapshot_scripts_read_themselves() {
        assert!(super::HOOK_SCRIPT.contains("__mci_console"), "the console ring has its marker");
        assert!(super::SNAPSHOT_SCRIPT.contains("location.href"), "the snapshot carries the address");
        assert!(super::SNAPSHOT_SCRIPT.contains("querySelectorAll(\"a[href]\")"), "the snapshot carries links");
    }
}
