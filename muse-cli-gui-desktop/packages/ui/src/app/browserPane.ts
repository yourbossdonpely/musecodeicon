import type { NativeBrowserPane } from "../types.js";

/**
 * The desktop shell's native browser pane, set once by the host app at startup.
 * Null in demo mode and plain browsers, where the tab renders an iframe instead.
 */
let pane: NativeBrowserPane | null = null;

export function setBrowserPane(next: NativeBrowserPane | null): void {
  pane = next;
}

export function getBrowserPane(): NativeBrowserPane | null {
  return pane;
}
