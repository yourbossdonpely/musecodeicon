# In-app browser

A globe button beside the file-tree icon opens a browser tab per thread: an
omnibox, back/forward, reload, per-thread history, and an always-visible "open
externally" link. Typing a question instead of an address searches the web and
lists hits; every page and every hit has an "ask the agent" button that drops
a research prompt into the thread's composer for review before sending.

On the desktop shell the page is a native webview pane, so every site loads
— there is no iframe to refuse embedding. Demo mode, plain browsers, and any
pane failure fall back to an iframe automatically.

## Web research

Non-URL input calls `POST /api/research/search` on the local server:

```json
>>> { "query": "tauri multiwebview" }
<<< { "results": [{ "url": "…", "title": "…", "snippet": "…" }] }
```

The server speaks TinyFish's MCP endpoint (`tools/call` for `search`), the
same call opencode's TinyFish provider makes. It is keyless by default; setting
`TINYFISH_API_KEY` in the environment switches to a keyed session. The key is
read at request time and never stored — see [README](../README.md#what-leaves-your-machine)
for what leaves the machine.

| Status | Meaning |
| --- | --- |
| 200 | `{ results }`, possibly empty |
| 400 | Blank query |
| 502 | TinyFish failed, timed out (25 s), overran the 256 KB cap, or reported an error such as an exhausted keyless quota |

The UI toasts a 502 and reads it as no results. Implementation:
`packages/server/src/research.ts`; route in `packages/server/src/server.ts`.

## The desktop pane

The shell (`apps/desktop/src-tauri/src/browser.rs`) hosts one native child
webview over the files panel, shared by every thread. The UI drives it through
Tauri commands, granted by `src-tauri/permissions/browser.toml` and
`capabilities/main.json`:

| Command | Effect |
| --- | --- |
| `browser_show(url?, rect)` | Creates (first call) or reuses the pane, places it, navigates when a URL is given, answers the live URL |
| `browser_hide` | Hides it; page and history wait underneath |
| `browser_navigate(url)` | Loads an http(s) URL; anything else is refused |
| `browser_back` / `browser_forward` | History steps via page script (Tauri exposes no native ones) |
| `browser_reload` | Reloads the page |
| `browser_rect(rect)` | Re-places the pane from the UI's measured rectangle |
| `browser_state` | `{ url, visible }` for syncing |
| `browser_snapshot` | The page as JSON: address, title, headings, links, buttons, text |
| `browser_console` | The console/error ring a hook script records, as JSON |
| `browser_console_clear` | Empties that ring; the console drawer's Clear button calls it |
| `browser_screenshot` | A PNG data URL of the pane (Windows only; the window must be on top) |

The tab's console drawer reads the ring (refresh/clear), starting from calls made after the
pane opened. In the iframe fallback it says so instead of pretending to read a frame it
cannot reach. Settings → Environment shows whether TinyFish research runs keyed
(`TINYFISH_API_KEY` in the server's environment) or keyless; only the boolean travels.

Each thread's browser holds multiple tabs over the one shared pane: the strip under the
omnibox switches, closes and adds tabs, and a link that would open a new window opens a new
tab (`browser://new-window`, denied as a real window) instead of escaping to the system
browser — the external button is still there for leaving on purpose. Downloads report through
`browser://download` (requested, then finished with the saved path), list under the tab strip,
and reveal in the file manager by id (`browser_reveal_download`); the UI never sends a path
back. Site permission prompts have no Tauri/wry handler in the pinned stack, so pages get the
engine's embedded defaults — that gap is tracked on issue #13 rather than papered over.

The pane reports `browser://navigated`, `browser://loaded` and `browser://title`
events, which the tab uses to sync its address bar. Links that would open a
new window leave for the default browser instead. Ask-agent attaches the
snapshot as page context; failures anywhere along that path silently send the
plain prompt.

## The agent's browser

During jobs the agent browses through the `browse` MCP server (real Chrome:
tabs, navigation, accessibility snapshots, screenshots, console and network),
which is the opencode equivalent. The status line under the tab's omnibox
reports whether that server is on. The embedded pane is the human's browser;
snapshots bridge what it shows to the agent through ask-agent.

## Contributor notes

- The multiwebview API needs Tauri's `unstable` feature. Everything it touches
  lives in `src/browser.rs`; `Cargo.lock` pins tauri itself, and any `cargo
  update` of tauri must re-check that module first.
- The frontend contract is `NativeBrowserPane` in `packages/ui/src/types.ts`,
  held by `packages/ui/src/app/browserPane.ts` and implemented in
  `apps/web/src/browserPane.ts`. The view must treat every rejection as "no
  native pane" and render the iframe.
- Suites: `cargo test` in `apps/desktop/src-tauri` (pane guards and parsing),
  `npm test` in `packages/ui` (history model, sync, snapshot context),
  `apps/web` (research route call) and `packages/server` (mocked TinyFish
  flows, keyless and keyed). A debug shell plus the CDP port
  (`WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=…`, with an
  isolated `WEBVIEW2_USER_DATA_FOLDER` next to a running install) drives the
  real commands end to end.
