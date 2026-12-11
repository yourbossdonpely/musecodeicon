import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { setBrowserPane, type BrowserDownloadEvent, type BrowserPaneRect, type NativeBrowserPane } from "@musecodeicon/ui";

/** Hands the UI the shell's native browser pane; a no-op outside the desktop app. Call once at startup. */
export function bindBrowserPane(): void {
  if (!("__TAURI_INTERNALS__" in window)) {
    return;
  }
  const onEvent = <T>(event: string, callback: (payload: T) => void): (() => void) => {
    const pending = listen<T>(event, (incoming) => callback(incoming.payload));
    pending.catch((error: unknown) => console.error(`MuseCodeIcon: ${event} listen failed`, error));
    return () => {
      pending.then(
        (unlisten) => unlisten(),
        () => undefined,
      );
    };
  };
  const pane: NativeBrowserPane = {
    show: (url, rect) => invoke("browser_show", { url, rect }),
    hide: () => invoke("browser_hide"),
    navigate: (url) => invoke("browser_navigate", { url }),
    back: () => invoke("browser_back"),
    forward: () => invoke("browser_forward"),
    reload: () => invoke("browser_reload"),
    setRect: (rect: BrowserPaneRect) => invoke("browser_rect", { rect }),
    snapshot: () => invoke<string>("browser_snapshot"),
    console: () => invoke<string>("browser_console"),
    consoleClear: () => invoke("browser_console_clear"),
    screenshot: () => invoke<string>("browser_screenshot"),
    onNavigated: (callback) => onEvent<{ url: string }>("browser://navigated", (payload) => callback(payload.url)),
    onLoaded: (callback) => onEvent<{ url: string }>("browser://loaded", (payload) => callback(payload.url)),
    onTitle: (callback) => onEvent<{ title: string }>("browser://title", (payload) => callback(payload.title)),
    onNewWindow: (callback) => onEvent<{ url: string }>("browser://new-window", (payload) => callback(payload.url)),
    onDownload: (callback) => onEvent<BrowserDownloadEvent>("browser://download", (payload) => callback(payload)),
    revealDownload: (id) => invoke("browser_reveal_download", { id }),
  };
  setBrowserPane(pane);
}
