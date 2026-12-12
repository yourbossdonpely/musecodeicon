# MuseCodeIcon — Build Log

How this Windows installer is produced, end to end, from the upstream copy to
`MuseCodeIcon_0.23.6_x64-setup.exe`. Anyone with these prerequisites can
reproduce it.

## Prerequisites

| Tool | Version observed |
|------|------------------|
| Node.js | v22.23.4 |
| npm | 10.9.9 |
| Rust / Cargo | 1.99.0 |
| `muse` CLI + `muse login` | Required to *run* the app (not to build it) |
| Tauri system deps (Windows) | WebView2 + MSVC Build Tools (Tauri 2 checks) |
| Network access | Yes — `fetch:node` downloads Node.js; NSIS is fetched by Tauri |

## Step 1 — What was copied from Helicon (MIT)

Upstream: https://github.com/HarjjotSinghh/helicon (MIT). The fork's `LICENSE`
now names Don PELY as the copyright holder, under the GNU General Public
License v3; the Helicon MIT notice itself is retained in it.

This folder (`muse-cli-gui-desktop/`) contains only the desktop pieces,
extracted with `git archive`:

- `apps/web` — React UI (shared with the browser demo)
- `apps/desktop` — Tauri 2 shell + Node sidecar scripts
- `packages/daemon`, `packages/server`, `packages/ui`
- Root npm files (`package.json`, `package-lock.json`, `tsconfig.base.json`,
  `.editorconfig`, `.nvmrc`), `LICENSE`, `README.md`, `CONTRIBUTING.md`

Deliberately NOT copied: the landing site, the VS Code extension, docs guides.
The clone used for the copy (`helicon-clone/`) was deleted afterwards.

### Updater disabled (before the rename)

Helicon ships an in-app updater pointing at `helicon.sh` and Helicon's GitHub
releases, which a renamed build would pull. Before renaming, the updater was
removed entirely:

- `apps/web/src/updater.ts` — `desktopUpdater()` returns `undefined` (the whole update
  manager was deleted afterwards, see the cleanup pass at the end)
- `apps/desktop/src-tauri/src/main.rs` — `.plugin(tauri_plugin_updater…)` removed
- `apps/desktop/src-tauri/Cargo.toml` — `tauri-plugin-updater` dep removed
- `apps/desktop/src-tauri/capabilities/main.json` — `updater:default` removed
- `apps/desktop/src-tauri/tauri.conf.json` — `plugins.updater` and
  `createUpdaterArtifacts` removed

## Step 2 — Rename to MuseCodeIcon

Bulk rename across 95 files, then targeted fixes:

- `@helicon/` → `@musecodeicon/`; `helicon-desktop` → `musecodeicon-desktop`
- Identifier `com.helicon.desktop` → `com.musecodeicon.desktop`
- `helicon://` → `musecodeicon://`; `HELICON_` → `MUSECODEICON_`
- Display strings "Helicon" → "MuseCodeIcon" (product name, window title,
  splash page, error pages in `main.rs`)
- Repo links → `yourbossdonpely/musecligui` (kept as the repo path then; renamed to `musecodeicon` after v3.0.0)
- Special cases: `MuseCodeIconApp.tsx` (renamed from `HeliconApp.tsx`),
  class names `MuseCodeIconController/Error/Client/Store/MspHost/Event`
- `fetch-node.mjs`: sidecar env var `MUSECODEICON_NODE_TARGET`, Linux binary
  `musecodeicon-node`
- README disclaimer added: *"Unofficial community project — not made, endorsed,
  or supported by Meta. Not affiliated with Meta."*
- Screenshots: upstream's `docs/assets/` images were replaced with captures of
  this build, and recaptured later from the running `musecodeicon.exe` window
  (home, thread, usage, settings). Nothing in `docs/assets/` shows upstream
  branding.

The GitHub repo path `yourbossdonpely/musecligui` was intentionally preserved at the
time (it is the repository name, not the product name); it was renamed to
`yourbossdonpely/musecodeicon` after v3.0.0, when the bridge GUI moved to `bridge-gui/`.

## Step 3 — Branding: the icon and gold-on-black

### App icon

The icon is drawn, not stock: `apps/desktop/assets/make-icon.py` (Pillow, no network) renders a
gold geometric M with a spark on a near-black rounded tile at 4x and downsamples it, so the
diagonals stay clean. It is the same mark the UI's `<Logo>` draws, so the taskbar icon, the
installer and the sidebar header show one logo. Tauri turns it into every platform size:

```bash
cd apps/desktop
python assets/make-icon.py && npx tauri icon assets/icon-source.png
```

That writes `src-tauri/icons/` (`.ico` for Windows, `.icns` for macOS, PNGs, Store/Square logos,
Android and iOS sets). The same PNGs are reused by the web build:
`apps/web/public/favicon-32.png`, `favicon.ico`, `apple-touch-icon.png`, `icon-128.png`.

Verified in the built exe with `[System.Drawing.Icon]::ExtractAssociatedIcon(...)`: the gold M is
the embedded icon. Re-run the command above if the source art changes, then rebuild.

### Dark and gold as the product default

Two changes, so the first paint is already dark:

1. `packages/ui/src/model/store.ts` — `defaultPrefs().theme` is `"dark"` (it was `"system"`).
   Light and system stay selectable in Settings → Appearance.
2. `apps/web/index.html` — the pre-paint script sets `data-theme = "dark"` unless stored prefs
   say otherwise, so nothing flashes light on a light-mode OS. Both `theme-color` metas are `#0A0806`,
   matching the Tauri window (`theme: "Dark"`, `backgroundColor: "#0A0806"`).
3. `apps/web/src/theme.css` — the accent family is gold (`oklch(0.845 0.152 87)` on dark, with
   near-black `--accent-fg`), the dark neutrals are near-black and warm-tinted (hue 78, `--bg`
   `oklch(0.112 0.008 78)`, sidebar `oklch(0.078 0.007 78)`), and the borders and hairlines carry
   a little gold; and the first-run folder art and `--chart-1` follow the accent.
   Light mode keeps the same gold accent on white.

The sidebar's "MuseCodeIcon is in your editor too" card was removed: this copy ships no VS Code
extension, and the card linked to a marketplace listing that does not exist.

## Step 4 — fetch-node tar fix (Windows)

`apps/desktop/scripts/fetch-node.mjs` downloads Node.js v22.23.2 and extracts
the zip with `tar`. On a Git Bash machine the first build failed with:

```
tar: Cannot connect to C: resolve failed
Error: Command failed: tar -xf C:\dev\…\node-v22.23.2-win-x64.zip …
  status: 128
```

Root cause: bare `tar` on PATH is Git Bash GNU tar 1.35, which reads a
`C:\...` path as a remote archive host. Fix (in `fetch-node.mjs`): on Windows,
use the system bsdtar explicitly:

```js
const tarCmd =
  process.platform === "win32"
    ? join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe")
    : "tar";
execFileSync(tarCmd, ["-xf", archive, "-C", cacheDir, `${dist.name}/${dist.member}`], { stdio: "inherit" });
```

After the fix: `sidecar ready: ...\binaries\node-x86_64-pc-windows-msvc.exe`
(83 MB, exit 0). Do not revert this — GNU tar cannot extract Windows-path zips.

## Step 5 — Exact build commands and results

All commands run from `muse-cli-gui-desktop/` on Windows (Git Bash).

### Install

```bash
npm install
```

Result: exit 0. Later rerun after the rename:
`added 5 packages, removed 5 packages, and audited 325 packages in 3s`.
Full output: `npm-install-musecodeicon.log`.

### Workspace build (includes `tauri build` for the desktop workspace)

```bash
npm run build
```

This runs `npm run build --workspaces --if-present`. Output (two runs
reproduced identically; latest rerun: `build-rerun.log`):

- `@musecodeicon/daemon`, `@musecodeicon/server`, `@musecodeicon/ui` —
  `tsc -p tsconfig.json`, clean, no errors
- `musecodeicon-desktop` → `tauri build` → `beforeBuildCommand`:
  1. `npm run build --workspace @musecodeicon/web` — `tsc -p tsconfig.json && vite build`
     → `✓ 5490 modules transformed`, `✓ built in 6.85s`, `dist/assets/index-*.js 1,159.86 kB`
  2. `npm run bundle:server --workspace musecodeicon-desktop`
     → `src-tauri\resources\server.cjs 501.4kb`
  3. `npm run fetch:node --workspace musecodeicon-desktop`
     → `sidecar ready: ...\binaries\node-x86_64-pc-windows-msvc.exe`,
     `bundled Node.js v22.23.2 for x86_64-pc-windows-msvc`
- Rust release compile: 24–27s (incremental), 2 pre-existing warnings in
  `main.rs` (unused `OsString` import, line 8; needless `mut`, line 206) —
  cosmetic only, not errors
- NSIS: `Running makensis to produce ...\bundle\nsis\MuseCodeIcon_0.23.6_x64-setup.exe`
- Exit code: **0** (`BUILDEXIT:0`)

Note: the web workspace builds twice — once inside `beforeBuildCommand` and
once as the last workspace — because `musecodeicon-desktop build` is
`tauri build` and the root script builds all workspaces. Normal.

### Tauri build (standalone rerun)

```bash
cd apps/desktop
npx tauri build
```

Result: exit 0 (`TAURIEXIT:0`), same NSIS bundle. Full output:
`apps/desktop/tauri-build-rerun.log`.

### Artifacts

| Artifact | Size |
|----------|------|
| `apps/desktop/src-tauri/target/release/bundle/nsis/MuseCodeIcon_0.23.6_x64-setup.exe` | 28 MB |
| `apps/desktop/src-tauri/target/release/musecodeicon.exe` | 14 MB |

All build artifacts are gitignored (`**/target/`, `**/src-tauri/binaries/`,
`apps/desktop/.cache/`, `dist/`, `*.exe`): nothing of the above is committed.

## Step 6 — Tests (for reference only)

`npm run test --workspaces --if-present` (full log: `test.log`):

- `@musecodeicon/ui`: **369 pass, 0 fail**
- `daemon` 59/61: 2 WSL probe tests (depend on local WSL/muse install state)
- `server` 207/221: symlink EPERM (needs symlink privilege) + live-`muse` "fetch failed"
- `web` 52/52

None of the failures are caused by the rename.

## Step 7 — Smoke test

Launched `musecodeicon.exe` directly: window title `MuseCodeIcon`, server
`HTTP 200` on its run port with page `<title>MuseCodeIcon</title>`, no
splash/error pages. With `%LOCALAPPDATA%\Programs\muse` temporarily renamed
away, it still started: `/api/env` → `museFound: false`, `musePath: null`
(onboarding path). Test processes stopped and the muse install restored.

## Step 8 — Cleanup pass: removing what a desktop-only copy cannot use

A fresh-eyes pass over the copy deleted the parts of Helicon's codebase that exist
for hosts this build does not have. Net change: 37 files, 105 insertions, 2,925
deletions.

- **The hosted `/try` demo** (`apps/web/src/demo/tryPage.ts`, `tryAnalytics.ts`,
  `TryBanner.tsx`, `device.ts`, their three test files, the `build:try` script and
  the `tryHtml` Vite plugin). It builds a page for the landing site, which is not
  in this copy, and it was the only thing keeping `VITE_TRY` branches in
  `main.tsx`. The local demo client (`npm run dev:demo`) stays.
- **The updater**: `packages/ui/src/model/updates.ts` (the whole `UpdateManager`),
  `apps/web/src/updater.ts`, `controller.attachUpdater` and its
  check/download/restart/pref methods, the `updates`, `autoUpdate` and
  `updatesPaused` state, the Settings “Updates” section, the sidebar update menu
  and its dot, the palette commands, and two test files. With the Tauri plugin
  gone there was nothing left to drive any of it.
- **The editor-extension framing protocol** (`app/host.ts`, 345 lines): theme
  forwarding from a parent page, `postMessage` commands, the framed-page clipboard
  workaround, and `setEditorHosted`. All of it talked to an editor extension that
  is not part of this build. `copyText` survives on its own in
  `app/clipboard.ts`.
- **The compact panel layout** (`components/panel/Panel.tsx`, `app/panel.ts`,
  `--view=panel`): the editor side panel. With the host gone nothing could open
  it, and it was the only reason `Onboarding`, `BootError` and `ThreadView` had
  `compact`/`bare` variants — those are gone too, so each screen has one shape.
- **Small leftovers**: the “MuseCodeIcon is in your editor too” prefs flag, the
  `?host=editor`/`?theme=`/`?view=panel` URL options, `setExternalFileOpener`,
  the `@tauri-apps/plugin-updater` dependency, two Rust warnings (a split
  `node_candidates()` replaces the `mut` that was unused off Unix).

Verified after the cuts: `tsc --noEmit` clean for `packages/ui` and `apps/web`;
`npm run build` exit 0 with no Rust warnings; installer rebuilt
(`MuseCodeIcon_0.23.6_x64-setup.exe`, 27 MB); the app launched, its window titled
`MuseCodeIcon`, its server answered `<title>MuseCodeIcon</title>` and `/api/env`
reported `museFound: true, museSignedIn: true`. Tests: `@musecodeicon/ui`
369/369, `@musecodeicon/web` 52/52; `server` and `daemon` keep only their
environment-bound failures (symlink `EPERM` without developer mode, WSL probes).

## Reproducing from scratch

```bash
# from this folder:
npm install
npm run build
```

If the Rust build stops with `called Result::unwrap() on an Err value: Os { code: 5,
kind: PermissionDenied }` inside `tauri-build`, a copy of the app or its sidecar is still running and
holding `target/release/node.exe`. Close the app (or stop that node process) and build again.

That produces the NSIS installer. For macOS/Linux bundles, CI runners are
required: `.github/workflows/release.yml` at the repository root builds all three
OSes when a `v*` tag matching `tauri.conf.json` is pushed (or
`gh workflow run release.yml --ref vX.Y.Z`). Pushing a workflow file needs a token
with the `workflow` scope: `gh auth refresh -h github.com -s workflow`.

## Remaining release blockers

Resolved on 2026-11-24 by the first tagged CI run, [45359114370](https://github.com/yourbossdonpely/musecodeicon/actions/runs/45359114370): `v0.23.6` published the Windows NSIS installer, the universal macOS `.dmg`, and the Linux AppImage, `.deb` and `.rpm`, plus `SHA256SUMS`.

Two things had to change first. The macOS leg had never compiled: `main.rs` used `OsString` in its `cfg(unix)` PATH helpers without importing it, so Windows-only builds hid a Unix-only error (fixed in `4d9fa7d`). And Linux waited on macOS, so a macOS failure skipped it; it now waits only on Windows, which creates the release.

What still stands between this tree and a release people can trust unconditionally:

| Blocker | State | What clears it |
|---------|-------|----------------|
| Windows installer unsigned | Was: SmartScreen showed "Windows protected your PC" → More info → Run anyway | Self-signed once for 0.23.8 with the author cert (DigiCert timestamped); the re-sign step lapsed afterwards (v1.2.1 and v3.0.0 shipped unsigned, verified Nov 27) and was restored for v3.0.1 and v3.1.0: signtool with the store cert `E000F884…7189`, sha256 + DigiCert timestamp, asset re-uploaded with SHA256SUMS regenerated. Zero-warning needs a commercial OV/EV certificate |
| macOS build not notarized | `tauri.macos.conf.json` signs ad-hoc (`signingIdentity: "-"`, `hardenedRuntime: false`) | An Apple Developer ID plus notarization, before Gatekeeper opens it without "Open Anyway" |
| Draft releases cannot hold the tag | tauri-action looks releases up with `getReleaseByTag`, which 404s for drafts, then tries to create one and gets `422 already_exists` | Let the first CI run create the release; do not pre-create a draft for `v0.23.6` |
| No updater | Was: plugin removed, CI ran with `includeUpdaterJson: false` | Restored 0.23.8 with own `latest.json` feed + minisign key (`~/.tauri/musecodeicon.key`, pubkey in `tauri.conf.json`); CI needs the `TAURI_SIGNING_PRIVATE_KEY` secret for future runs |

Reproducing the Windows installer works locally with the commands above; macOS and Linux bundles come from the workflow, because neither can be cross-built on Windows (an Apple target fails at `objc2-exception-helper` before reaching this crate).

## Recent work (running log — newest last)

Standing rule: every finished piece of work gets written down here and in the READMEs as part of the work itself, so any other AI or person can follow along.

### v0.23.9 — update-check feedback, changelog link, author name

- Checking for updates toasts the result (up to date, or the error).
- The What's-new dialog's changelog link opens the release notes.
- Display name standardized to **MuseCodeIcon by Don PELY** (installer, window title, sidebar, docs).

### v0.23.10 — bridge GUI feature ports

Ported from the bridge GUI (`gui/`, `muse-bridge.js`) into the desktop app, adapted to its MSP architecture:

- **Follow-up chips** (`packages/ui/src/model/suggestions.ts`): model appends `[SUGGEST]`; transcript renders clickable chips; controller appends the suffix on plain sends only, display text stays clean.
- **@ mentions** (`model/mentions.ts`): composer caret tracking, directory listing/drill-down, file completion; file contents resolve onto the wire at send.
- **Checkpoints + undo**: no port — desktop per-file undo/review was already superior.
- **Share links**: `POST /api/shares` + public `GET /share/:id` (memory-only, unguessable ids); thread menu copies the link. The endpoint had to move out of the files sub-router (it 404'd there), and the server accepts the `assistant` role.
- **Compact**: no port — native Muse compaction was already end-to-end.
- **Parallel runs**: no port — per-session turns plus queue/steer/unqueue already cover it.
- **Read-aloud** (`model/speech.ts`, `app/speech.ts`): speaker button in the turn footer, Web Speech engine preferring a female English voice, Settings → Read aloud (voice, speed, test); sending or stopping ends playback.
- **Diagnostics** (`packages/server/src/diagnostics.ts`): Check syntax button on the files-changed card; node/JSON/py_compile/tsc/PowerShell checks, issues per file, honest skips; Windows CRLF tool output parses to the right line.
- **Task modes** (`model/modes.ts`): Build/Supervised/Plan/Research/Debug picker in the composer, per thread with a default; plan/research/debug frame prompts on the wire; fallback chips tune to the mode. Framing only — permissions untouched.
- Suites at release: UI 415, daemon 61, web 69, server 216 pass with 10 pre-existing Windows symlink-EPERM failures (proven on the clean tree).
- Release mechanics learned: the first `v0.23.10` run failed macOS/Linux at updater signing (`failed to decode secret key`) because the `TAURI_SIGNING_PRIVATE_KEY` repo secret was invalid; fixed by re-setting both secrets from `~/.tauri/musecodeicon.key` / `.pass` (validated first with `tauri signer sign` locally) and re-running. Note the key file on disk is base64 single-line and the password file has no trailing newline — set secrets with exact bytes.
- Known gap: Windows builds with `--no-sign`, which also skips updater signing, so `latest.json` has no Windows entry; Windows users install from the release page.

### v0.23.11 — delete thread, right-click menus, spelling

- **Delete thread** below Archive thread (sidebar + thread header), confirmed, danger-toned. The daemon deletes the session with turns/attachments/shell runs/usage and keeps a `deleted_sessions` tombstone so discovery never resurrects the host's copy; refused with 409 mid-turn. Muse itself keeps its session.
- **Right-click menus** on sidebar thread and project rows showing exactly the three-dots actions; item lists are shared components (`ThreadMenuItems`, `ProjectMenuItems`) with dropdown/right-click twins in `overlays.tsx`, so they cannot drift.
- Author spelling corrected to **Don PELY** in the top menu, titles, sidebar, installer copyright, LICENSE, changelogs and docs.
- Verified the 5-hour rolling-window pill already sits in the sidebar footer between Refresh and Usage.

### v0.30.0 — skill folders and routing

- **Skill folders** (`packages/server/src/skills.ts`): the daemon keeps user folders (`settings.skill_folders`) and always scans `~/.agents/skills`; every subfolder with a SKILL.md becomes a `folder:<name>` skill (frontmatter name/description, capped at 1000 per folder) merged into the catalog with Muse's own listing winning name clashes. Bodies serve through the existing skill endpoint, read straight from disk.
- **Management UI**: puzzle-piece button in the thread header (workspace skills to invoke, add-folder input, link to Settings) plus a Settings → Skills section (agents-folder status, folder list, routing toggle).
- **Routing** (`routeSkill` in `model/slash.ts`): plain prompts matching a folder skill (name ×3, description ×1, needs ≥3 with a strict winner) send with its instructions and a toast. Matching is synchronous so sends keep exact timing — an earlier async version hung the double-Enter test; only folder skills route since Muse loads its own itself.
- Test isolation lesson: server tests now run with an empty temp home, after the real machine's 12k-skill agents folder leaked into catalogs and crashed a run printing the diff.

### v1.1.0 — guided install, message Edit/Rollback

- **Guided install**: the setup screen's Muse steps grew an Install Muse button. `POST /api/env/install` runs Meta's official installer (PowerShell `irm|iex` on Windows, `curl|bash` elsewhere) through a 15-minute runner, then re-probes and returns the fresh environment. No redistribution — bytes come from Meta. Also fixed the server never passing its `home` option into the environment probe.
- **Edit**: sent messages offer Edit alongside Copy — an inline editor resends the revised text as a new turn (Enter sends, Esc cancels, IME-safe). Read-only threads keep copy only.
- **Rollback**: sent messages offer Rollback, which forks the session with a cut point through that turn (`session/fork` + `cutPoint.lastTurnId`, per the SDK spec) and opens the `(rollback)` branch; the original stays intact. Only finished turns roll back (the button disables mid-turn, and `forkBoundaryInvalid` explains otherwise).
- Test lesson: a failing controller test that throws before `stop()` leaves the runner hanging at teardown with workers idle — bisect with `--test-name-pattern` and look for the skipped cleanup.

### v1.2.0 — UI polish round

- **Palette**: Pages group (settings, usage) plus a Current thread group (stop, compact, read aloud, share, syntax check, fork, archive, delete) reusing the controller actions. Items gained a danger tone.
- **Timeline rail**: turn blocks carry `turn-<session>-<key>` anchors; a minimap on wide screens colors segments by status (running pulses gold, failed red) and jumps on click.
- **Composer**: input auto-grows via `field-sizing: content` (40vh cap); toolbar Templates picker keeps named starters in prefs (cap 50) with fill-in and delete. Draft persistence already existed.
- **Empty states**: `STARTER_PROMPTS` in `model/suggestions.ts` fill (never send) from empty threads and threadless project screens.
- **Density**: `density` pref (comfortable/compact) tightens transcript gaps and sidebar rows; Settings Appearance toggle + palette action. Theme system needed nothing (dark/light/system already measured).
- **Progress**: `tracked()` runs install/share/diagnose/compact with a spinner toast past 300ms and Cancel wired to an AbortSignal through `webClient.call`; cancel reports "stopped waiting" honestly since the server may finish anyway. Same-key double runs refuse.

### v3.0.0 — prompt history, MCP, review, terminal, schedules, auto-attach

- **Prompt history** (`components/composer/Composer.tsx`, `model/fold.ts`): Up/Down in an empty composer recalls sent prompts, terminal-style.
- **MCP servers** (`packages/server/src/mcp.ts`, `McpSettings` in Settings): user scope only — project merging needs process CWD control the server does not have. Add a stdio command or streamable-HTTP URL, remove with one click; new sessions pick them up. OAuth stays in the terminal (`muse mcp login <name>`).
- **Review pass** (`controller.reviewChanges`, `components/thread/ChangedFiles.tsx`): one click sends the thread's edited files for review, most important findings first; empty threads toast "Nothing to review" instead of sending.
- **Terminal card** (`components/thread/TerminalCard.tsx` in the thread dock, `controller.runCommand`): shell commands run through the existing shell proxy (`runShellProxy`) with output kept on the thread; the composer's `!` prefix keeps working the same way.
- **Schedules** (daemon `schedules` table, `GET/POST/PATCH/DELETE /api/schedules`, sweep in `server.ts`, `ScheduleSettings`): local-HH:MM daily clock per thread with per-day picks; fires while the app runs, catches up once for missed days, queues behind busy turns, is deleted with its thread, and is disabled instead of fired when its thread vanished another way.
- **Auto-attached context** (`extractBarePaths` in `model/mentions.ts`, Composer send path): bare `dir/file.ext` tokens share the 3-file, 20k-char cap with `@` mentions and get `File <rel>:` headers (no `@`). URLs, traversal, extensionless and single-word tokens are rejected; unreadable paths stay literal.
- Suites at release: ui 439/439, daemon 61/61, web 69/69, server 232 pass with the same 10 pre-existing Windows file-viewer symlink failures. Shipped as v3.0.0 because v2.0.0 already names an old-bridge release.

### v3.1.0 — queued message edit + send-now, file tree icon colors

- **Queue** (`controller.takeQueued/editQueuedMessage/sendQueuedNow`, `QueuedRow` in `components/requests/Requests.tsx`): queued rows offer Edit (pencil, or click the text) and Send now (paper plane) beside Remove. Muse exposes only `turn/unqueue`, so both lift the turn and re-send: edits re-queue the new text behind the running turn, send-now steers it into the running turn (or starts it when idle). Already-started turns refuse with a toast and never double-send; files-only messages stay queued; attachments don't ride along (toast says so); read-only threads keep text + remove only. Editor is IME-safe, Enter saves, Esc cancels, and a failed send keeps the draft for retry.
- **Icons** (`model/fileicons.ts`, `components/files/FilesPanel.tsx`): folders are gold, with purpose colors by name (`.git` orange, `api` sky, `server` violet, `scripts` emerald, `config` slate, `docs` blue, `tests` green, `assets` pink, `components` cyan, build output stone, `node_modules` dimmed); every file type gets its VS Code-conventional hue (JS yellow, TS blue, JSON amber, Markdown sky, HTML orange, Python green, Rust stone, Go teal, media pink/rose/violet/red). Exact names beat extensions (`Dockerfile`, `Makefile`, `.gitignore`); unknown dotfiles stay quiet. Every tone ships a light/dark pair; classes are full literals because Tailwind cannot see interpolated names. Tabs and search results share the tree's colors through `iconFor`.

### v3.2.0 — handoff, worktrees, symbols, forecasting, review fixes, bulk ops

**Handoff.**

- **Format** (`model/handoff.ts`): human Markdown plus a fenced `json handoff-data` block the parser alone trusts, headed by a `<!-- musecodeicon-handoff v1 -->` marker. Caps mirror shares (200 turns, 50k chars a side, 1MB). Queued/in-flight echoes ride along as prompt-only turns; side chats export only their own turns.
- **Export** (`POST /api/threads/export`, thread menus): the server validates the marker and size, then writes a server-generated safe name (`musecodeicon-thread-<slug>-<date>.md`, numbered when taken) into the project folder — no request bytes reach the path. The viewer opens on the file.
- **Import** (project menu): file picker → `parseHandoffFile` (loud refusals for non-exports) → preview modal (title, turns, model, date) → `resumeImportedThread` starts a new thread with the transcript as its opening context (first turn for setup plus newest until 24k chars, trimmed middle disclosed; echo stays a one-liner).
- **Scope note**: no archive storage — the `.md` file is the portable artifact, and resume is a fresh session, since MSP offers no import primitive. Diffs are not re-aggregated (that logic lives in the view layer); replies carry the story.

**Worktrees.**

- **Server** (`server/src/worktrees.ts`, `/api/worktrees`, `/api/worktrees/prune`): porcelain parsing, strict branch validation (no shell metacharacters, git's own ref rules), slug folders under `.worktrees/`. Git runs via argv (`git -C`, never a shell string) through the injectable shell runner. Add creates the branch with `-b` only when `show-ref` says it is new; remove matches git's own listing (main is always first, so it can never be removed), refuses lived-in checkouts (any threads, archived included) unless forced, and lets git refuse dirty trees unless forced; prune drops stale admin files. SSH and WSL checkouts refuse with honest reasons.
- **UI** (project menu → Worktrees… modal): list with main/stale/locked badges, add-by-branch, remove with confirm plus force-after-refusal, prune button, per-row New thread here (adds the folder as a project first via `newThreadIn`).
- Test notes: route tests stub shellRunner and assert argv (no shell strings); one end-to-end test drives real git in a temp repo (skips when git is absent) — it caught two real bugs: `--verbose` cannot combine with `--porcelain`, and Windows backslash-vs-slash paths need normalizing before comparison.

**Symbols.**

- **Server** (`server/src/symbols.ts`, `/api/files/symbols`, `/api/files/symbol`): regex definition finder per language family (TS/JS, Python, Rust, Go, Java, PHP, Markdown headings), capped (200/file, 256KB files skipped). Snippets capture the definition block — brace depth for braced languages, indentation for Python — plus decorators above, bounded (100 lines/8k chars) with a truncation marker.
- **UI**: typing `#` after a file path in `@` completes its definitions (🔣 rows, `name · kind`); sending `@path#name` attaches just that block (`File @path#name:`), sharing the 3-file cap; unknown symbols stay literal like missing files. `splitMentionRef` in `model/mentions.ts`.

**Forecasting.**

- **Model** (`model/plan.ts`): each meter row gains a forecast from the burn rate, projected linearly from the window start through the reading (weekly defaults to a 7-day window): "Cap in 1h 3m" when the cap lands before reset, "On pace · ~62% at reset" otherwise, "May already be capped" when the projection is already past, "On pace" for untouched windows, nothing once reset. Computed at the observed time since readings lag reality; relative durations only, so no locale-dependent clocks.
- **UI** (`PlanMeter`): appended to each row's resets line and to the sidebar pill's tooltip.

**Review fixes.**

- **Model** (`model/review.ts`): review turns are recognized by their prompt head (`REVIEW_PROMPT_HEAD`, shared with the send path so the marker can never drift); `APPLY_REVIEW_PROMPT` sends the model back over its own review file by file.
- **Flow** (`controller.applyReview` + `ApplyReviewButton` in `Transcript.tsx`): replies to review turns grow an "Apply findings" button (hidden when read-only); the controller re-verifies a finished review exists and otherwise toasts "Review the changes first". No finding-parsing: the model re-reads its own review.

**Bulk ops.**

- **Selection** (`selectedSessions` in the store, `toggleThreadSelected`/`clearThreadSelection`): thread rows grow a Gmail-style checkbox over the status glyph on hover (always visible when ticked), with pressed-state labels; in-memory only, cleared by acting or by hand.
- **Bulk bar** (top of the thread list while anything is ticked): count plus Archive, Pin/Unpin (label follows unanimity), Delete (one confirm for all), Clear.
- **Controller** (`bulkArchive`/`bulkDelete`/`bulkPin`): optimistic removals, navigate-away when the open thread is affected, one summary toast; archive keeps a single Undo for all of them; per-item failures roll back and are counted, never silent.
- Suites at release: ui 475/475, daemon 61/61, web 69/69, server 250 pass with the same 10 pre-existing Windows file-viewer failures.

### v3.2.1 — Windows updater repair, turn rail position, chip prefill

- **Updater repair** (`.github/workflows/release.yml`): the release pipeline built Windows with `--no-sign`, and unsigned builds produce no updater artifacts — so `latest.json` carried macOS/Linux entries only and no Windows install ever saw an update. The Windows job now imports the author's code-signing certificate from the `WINDOWS_CERTIFICATE` / `WINDOWS_CERTIFICATE_PASSWORD` repo secrets into the runner's cert store before the Tauri build (base64 PFX, random 32-char password, key files wiped after upload), and builds without `--no-sign`; `tauri.conf.json` already carries the cert thumbprint. Next releases ship a signed installer plus a Windows feed entry, so in-app update checks finally work on Windows. Note: installs predating the first signed release must reinstall once from GitHub, since no earlier feed has a Windows entry to update from.
- **Turn rail** (`Transcript.tsx`): the turn timeline rail now sits left of the scrollbar instead of floating over it (plus a JSX-root fix the move needed).
- **UX** (`FollowUpChips` in `Transcript.tsx`): clicking a suggestion now puts it in the thread's composer via the existing `prefillComposer`/`draftHandoff` path for editing, instead of sending it immediately.

### v3.2.2 — bright sidebar row, smoke-test title fix

- **UX** (`.row-active` in `apps/web/src/theme.css`, `NavRow` + `ThreadRow` in `Sidebar.tsx`): the current thread/nav row swaps the faint 5.5% neutral wash for a 20% gold wash plus a solid 3px gold edge, so the open chat is findable at a glance in both themes. 20% is the strongest wash that keeps the row's smallest text at AA (measured: light subtle 4.68, dark 7.45); the edge bar carries the signal and never sits under text. The shared `bg-active` token is untouched, so bulk bar, badges and progress bars keep their look.
- **CI** (`.github/workflows/release.yml`): the macOS/Linux smoke tests grepped the served page for the exact `<title>MuseCodeIcon</title>`, which the Nov 27 brand audit renamed to `MuseCodeIcon by Don PELY` — so both jobs failed on healthy bundles for v3.2.0 and v3.2.1. The check now matches the `<title>MuseCodeIcon` prefix, immune to future suffix tweaks.
- **Changelog**: `changelog.generated.ts` gained the 3.2.1 entry the release commit missed (the "in step with the released version" test caught it), and the test's stale `sync-changelog.mjs` comment now names the generated file.

### v3.2.3 — queue reorder, full-spectrum icons, split chips

- **Controller** (`controller.moveQueuedMessage` + `resendQueued`): Muse offers no reorder, only unqueue and send-to-back, so a move lifts the whole queue and re-sends it in the new order (lifting just the moved span would leave local rows and server turns disagreeing). Refuses with a toast when any queued message is files-only or carries attachments, since those cannot go again; when a turn starts mid-move, lifted messages are re-queued where they were; a re-send that fails lands its texts in the composer instead of vanishing. Idle queues start the first re-send and queue the rest.
- **UI** (`QueuedList`/`QueuedRow` in `components/requests/Requests.tsx`): rows grow a grip handle (Phosphor `DotsSixVertical`, first in `icons.ts`) with the sidebar's pointer-drag convention — 6px slop, gold drop indicator, end-drop zone — plus arrow-key moves on the focused grip. One move at a time, hidden while read-only, single, editing, or mid-move; the edit flag lifted to the list so a reorder can never eat an open draft (self-healing if the editing row unmounts).
- Tests: 6 new controller cases (order + server sequence, idle start, both refusals, mid-move restore, no-ops, composer rescue).

- **Icons** (`model/fileicons.ts`): nothing in the tree is white anymore. New explicit tones for logs (amber), licenses by basename whatever the suffix (lime), text (teal), YAML (red), TOML (orange), XML (lime), CSV (green), INI family (yellow), locks (pink), SQL (cyan), fonts (indigo), archives (yellow), installers (red), libraries (orange), Office docs, GraphQL, protobuf, PowerShell (blue) and batch (green); dotfiles, `node_modules` and unknown folders lost their quiet/dimmed look. Anything still unmapped hashes its name (FNV-1a) over the 17 chromatic tones — grays excluded, stable across renders — so neighbors differ instead of sharing one gold. `isCode` stays on the signature so callers read unchanged.
- **Chips** (`FollowUpChips` in `Transcript.tsx`): each follow-up is a split pill — the label sends as-is (explicit session id, queues behind a running turn), the pencil divider button drops it in the composer for editing. Same secondary-button shell, no nested buttons, labelled for assistive tech.
- Tests: `fileicons.test.ts` rewritten for the new contract (named tones, basename beats extension, nothing-subtle sweeps, folder spread).
- **Status** (`StatusGlyph.tsx`): input turns indigo (matching its row text instead of sharing approval amber), watching turns sky blue, unread turns green (matching its Done text); running stays gold, approval amber, failed red. Idle rows stay unmarked.

### v3.3.0 — ten composer speedups, color everywhere, lasting fixes

#### Voice, buttons and queue edits (shipped unlogged, recorded here)

- **Voice** (`model/speech.ts`, `app/speech.ts`): neural/premium voice preference, sentence-chunked delivery with a generation guard, spoken expansions (`e.g.`, `&`, `@mentions`).
- **UX**: reply speak/copy buttons always visible; queued-message edits grow Save/Cancel.
- Tests: `speech.test.ts` (scoring, expansions, chunking).

#### Rollback on live-looking turns

- **Fix** (`PromptBubble` in `Transcript.tsx`, `controller.rollbackTo`): the rollback button used to disable while its turn looked live — and a quiet stream can leave a finished turn looking live forever (the watchdog flags it but never clears it), so rollback silently did nothing on exactly the threads needing it most. The button now always attempts; Muse refuses genuinely-running turns with the existing "still running" toast. The in-flight busy guard toasts instead of silently dropping, and the button shows a wait state while rolling back.
- Tests: one new controller case (a second concurrent rollback toasts instead of vanishing).

#### composer speedups 1–2: dictation, snippets

- **Dictation** (`app/dictation.ts`, `model/dictation.ts`, mic in `Composer.tsx`): Web Speech recognition appends finished utterances to the draft with live interim text, pulsing listen state, silence auto-resume with a spin guard, per-code error toasts, and a session guard so stale recognizers land on nothing. Stops on send and unmount; disabled with reason where unsupported.
- **Snippets** (`model/snippets.ts`, `TemplatesPicker`): templates accept `${1:label}` tab stops, `$1` mirrors (bare `$1` without a definition stays literal, so shell keeps its dollars), `$0` final caret, and `${date}`/`${time}`/`${datetime}`/`${cwd}` built-ins. Filling selects the first stop; Tab/Shift-Tab walks them with drift tracking as you type, until the caret moves by hand. Picker rows show field counts.
- Tests: `dictation.test.ts` (merge, error copy), `snippets.test.ts` (expansion, mirrors, literals, stops, context).

#### cold-start thread warmup

- **Preload** (`controller.preloadRecentThreads`, scheduled 1.5s after boot): loads the 4 newest unopened threads in the background (pinned first, two at a time), so clicking one is instant instead of waiting on resume+page round trips. Archived and settled threads stay cold; an explicit open wins ties through the existing load coalescing; disposed controllers cancel. One shot per boot.
- Tests: 2 new controller cases (newest warmed, archived/settled skipped; cap of four with pinned first).

#### composer speedup 10: scheduled send

- **Controller + prefs** (`scheduleSend`/`cancelScheduledSend`/`rearmScheduledSends`, `prefs.scheduledSends`): one-shot delayed sends, text only, persisted in prefs and re-armed on boot. Overdue ones fire at once when recent; older than half a day drop with a toast. Firing forgets first so failures never resurrect; missing threads drop with a word; sends queue behind running turns.
- **UI** (`SchedulePicker` + pending chips in `Composer.tsx`, `formatCountdown`): quick picks (15m/30m/1h/3h) plus custom datetime, per-thread countdown chips with cancel. Thread composer only; blocked with explanation when files ride along.
- Tests: 4 controller cases (fire, cancel, guards, re-arm matrix), revivePrefs round-trip, countdown formatting.

#### composer speedup 9: persistent drafts

- **Finding**: draft text already survived restarts (`useDraft` ↔ localStorage); only the attachment tray vanished.
- **UI** (`useDraftFiles` in `Composer.tsx`, snapshots in `attachments.tsx`): tray files persist as inline-base64 JSON beside the text (1.5MB budget, over-budget trays drop the snapshot instead of a partial one) and come back with fresh preview URLs. Value and updater sets both persist.
- Tests: `attachments.test.ts` (round-trip, budget refusal, invalid shapes).

#### composer speedup 8: batch composer

- **UI + controller** (`splitBatch` in `model/batch.ts`, `controller.sendBatch`, batch button in `Composer.tsx`): drafts split on `---`-only lines (fenced blocks keep theirs, empties drop, CRLF-safe); one click fires each part in order — first starts when idle, the rest queue — with a count toast and a partial-progress toast on failure. Thread composer only; attached files stay in the tray.
- Tests: `batch.test.ts` (splits, fences, CRLF), 1 controller case (order, flags, idle start, guards).

#### composer speedup 7: smart paste

- **Paste** (`model/paste.ts`, textarea `onPaste` in `Composer.tsx`): code-looking pastes auto-fence with detected language (conservative signals, never double-fences, single lines untouched); a URL over selected text becomes `[text](url)`; a lone URL pastes now and unfurls to `[title](url)` when the title arrives, dropped silently when the draft moved on. Images keep attaching as files.
- **Titles** (`linkTitle.ts`, `POST /api/link-title`, `controller.linkTitle`): public-host-only fetch (loopback/private/link-local/multicast/reserved refused on every resolved address incl. mapped v4, redirect chain re-checked), http(s) without credentials, HTML-only, 256KB/6s caps, first `<title>` entity-decoded. Failures stay silent by design — the bare URL stands.
- Tests: `paste.test.ts` (urls, code spotting, languages, fences), `linkTitle.test.ts` (urls, ranges, titles, fetch matrix), 2 route cases, 1 controller case.

#### composer speedup 6: quote-to-ask

- **UI** (`Transcript.tsx`, `quoteSelection` in `model/format.ts`): selecting transcript text floats an "Ask about this" pill above the selection; one click drops a capped markdown quote in the composer. Tracks selectionchange, hides on scroll/Escape/collapse, skips read-only threads and sub-3-char selects; mousedown is swallowed so clicking never eats the selection first.
- Tests: `quoteSelection` quoting and capping in `format.test.ts`.

#### composer speedup 5: searchable prompt history

- **UI** (`HistoryPalette.tsx`, history button in `Composer.tsx`): cmdk palette over the open thread's sent prompts (newest first, deduped via `uniquePrompts` in `model/fold.ts`); picking one fills the composer with caret at the end. Per-thread: no prompt text is persisted anywhere, so cross-thread search would need a store first.
- Tests: `uniquePrompts` dedupe cases in `fold.test.ts`.

#### composer speedup 4: live token estimate

- **UI** (`DraftEstimate` in `Composer.tsx`, exported `estimateTokens` in `model/usage.ts`): the bottom row shows `~N tokens · ~$M` for the draft, priced with the thread's model rates when published. Honest tooltip: draft text alone, files and mentions add more, reply costs extra. Tokens-only on the new-thread composer.
- Tests: `estimateTokens` cases appended to the existing `usage.test.ts` (which this change briefly overwrote and restored — the count dip to 494 was that overwrite, not lost coverage).

#### composer speedup 3: draft polish

- **Server** (`polish.ts`, `POST /api/polish`): one cheap `muse exec` (minimal effort, single step, no session log) rewrites the draft three ways — tighten, expand, fix tone — with code, paths, mentions and commands held byte-identical. Unknown modes, empties and oversized drafts are 400s; failed or empty model answers are 500s.
- **UI** (`PolishPicker` in `Composer.tsx`, `controller.polishDraftText`): sparkle menu in the pickers row with a busy spinner; applying swaps the draft and toasts Undo, and backs off with an honest toast when the draft moved mid-flight. One polish at a time.
- Tests: `polish.test.ts` (prompts, caps, sanitize), 3 route cases, 1 controller case.

#### release notes on the releases page

- **CI** (`notes` job in `.github/workflows/release.yml`): releases shipped with boilerplate bodies only. A post-build job now prepends the tagged version's `changelog.generated.ts` entry (the same notes the app shows in-app) under a `## What's new in X` header, idempotently. Backfilled v3.2.0–v3.2.3 by hand with the same text.

#### skill routing matches the chat

- **Fix** (`routeSkill` in `model/slash.ts`): raw word-overlap let generic words crown arbitrary skills from huge catalogs. Now: stubs under two content words never route; tiny catalogs (≤4) keep plain hits with a strict margin; big catalogs weight hits by rarity across the catalog, need score ≥ 2 with margin ≥ 1.5, and need two distinct shared words (one is an ecosystem, not a topic).
- **Verified** on the author's real 1000-skill scan: 10 sample prompts — old code misrouted two (testcontainers on "unit tests", silence-or-generic elsewhere), new code stays silent on all generic/anaphoric prompts and routes distinctive ones to the right skill (cate-cli twice); ~6ms per send, safe for send timing.
- Tests: 3 new `slash.test.ts` cases (stubs, margin, weighted rarity + corroboration).

#### deleted threads stay deleted on usage re-import

- **Fix** (`importOmpUsage` in `ompUsage.ts`): the usage importer was the one session writer that ignored tombstones, so re-importing resurrected a deleted OMP thread's row. It now skips the row while still counting the calls. (Verified the main delete chain end to end: tombstones persist, discovery/load/update/archive all respect them.)
- Tests: 1 new `ompUsage.test.ts` case (delete → re-import stays gone, calls intact).

#### multicolor transcript chrome, skills docked in files

- **Work log** (`items.tsx`, `TOOL_TONES` + `Row iconTone`): all 13 tool kinds read in their own hues — shell green, read sky, edit amber, write lime, search cyan, list violet, web blue, question fuchsia, plan emerald, agent orange, goal rose, monitor teal, generic purple. Side chats fuchsia, history indigo, peer messages pink, thought dots violet, diff pencils amber. Warn/danger tones still override everywhere.
- **Prose + footer** (`theme.css`, `Transcript.tsx`): numbered-list markers cycle gold/teal/purple; footer shows Completed in sharp yellow, sky clock with violet meridiem, green speed, red cost, gold speaker, sky copy; the chip edit pencil turns gold.
- **Header + plan** (`ThreadView.tsx`, `Requests.tsx`): project gold, branch orange, lock amber, files cyan, VS Code blue, skills violet, cards teal; plan header emerald, cancelled rose, todo sky.
- **Skills strip** (`FileSkills` in `FilesPanel.tsx`): collapsible bottom section with count badge, workspace skill list, add-folder form and Settings link; loads on first expand, top menu untouched.
- Tests: none — className/CSS/JSX only, covered by the UI suite staying green.

#### file tree context menu

- **UI** (`FileTreeMenu` in `FilesPanel.tsx`, wrapping `TreeFile`/`TreeDir` rows): right-click replaces the browser menu. Files offer Open, Open in default app, Copy path, Copy relative path, Copy name, Copy as @mention, and Reveal in Explorer/Finder; folders offer Expand/Collapse, the three copies, and Reveal. Copies toast with the text; reveal passes the folder itself (or the file's parent) and disables honestly on SSH.
- **Model** (`absoluteEntryPath`, `revealTarget` in `model/paths.ts`): cwd joining in native separators, null-safe.
- Tests: 2 new `paths.test.ts` cases (joining per platform, reveal targets).

### v3.3.2 — idle auto-follow

#### Idle auto-follow in threads

- **UI** (`Transcript.tsx`): while a turn runs and the reader sits up-thread without input for two minutes, the view glides back to the latest on its own. Only real input (wheel, touch, scroll keys) resets the clock; programmatic scrolls never do, and any scroll by hand postpones it. Checked every 15s; manual Latest pill unchanged.
- Tests: none — timer/DOM behavior without a harness, covered by the UI suite staying green.

### v3.3.3 — thoughts stay open, GPL-3.0, tests in CI

#### Send-fix verification (mkl-verify-fix)

- **Verify** (fix `5a6a5b1`, `controller.ts` + `Composer.tsx`): the mid-flight regression test fails on the pre-fix tree for exactly the reported reason (`the send stays where it began: 's2' !== 's1'` — `deliver()` falls back to the live route when the skill path passes no pin) and passes on `v3.3.1`; whole UI suite 529/529 on the release tree. Run in throwaway git worktrees with identical `node_modules`, byte-identical test file both sides.
- **Caveats found while verifying.** The new-thread test passes on both trees (baseline binds synchronously before any await, and the fixture's only project is `/work/app`), so only the mid-flight test counts as regression evidence. A failing test also never reaches `stop()`, leaving controller timers alive so `node --test` never exits — the baseline run had to be killed after its TAP showed all tests done; pristine baseline exits 171/171 clean.

#### License: GPL-3.0, copyright Don PELY

- **License** (both `LICENSE` files, both READMEs, all eight `package.json`
  manifests, `Cargo.toml`): MuseCodeIcon is now licensed under the GNU
  General Public License v3 (`GPL-3.0-only`), copyright (C) 2026 Don PELY,
  replacing the MIT License. Both `LICENSE` copies are the full verbatim GPL
  text with a Don PELY header and identical content. The Helicon MIT notice
  and the other third-party MIT attributions (Meta SDK, Beautiful UI, beUI,
  Rare UI, T3 Code, Tailwind) are retained — MIT requires its notice to travel
  with that code, and those portions keep their own license. Manifests
  previously declared no license field at all.
- Tests: none — license text and metadata; all `package.json` re-validated as
  JSON and `Cargo.toml` parses (`cargo metadata`).

#### Thoughts come out open, and stay visible after the turn

- **UI** (`items.tsx` `ReasoningRow`, `Transcript.tsx` `TurnBlock`): thought
  blocks now start expanded (`defaultOpen`) instead of waiting for a click,
  and reasoning entries are exempt from the finished-turn work-log fold, so
  thoughts stay on screen in chronological position when a turn ends. Tool
  calls and commands still fold into the work-log header; a turn with only
  thoughts gets no header. Individual thoughts remain collapsible by their
  own chevron. The header summary never counted thoughts, so it is unchanged.
- Tests: none — render behavior without a DOM harness; `tsc` clean and the UI
  suite stays 529/529.

#### Server honesty pass: SSH exports, busy ports, dead title queue

- **Fix** (`server.ts`): `/api/threads/export` now refuses SSH projects with the same 400 its
  sibling routes give, instead of letting `join("ssh://host/x", ...)` fail as an opaque 500.
  `listen()` handles the socket's `error` event, so a port already in use reports
  "Port <n> is already in use" and exits 1 rather than dying on an uncaught exception.
  `close()` kills any `muse login` child still in flight. `emit()` drops a sink whose write
  threw, as its comment always claimed, instead of re-throwing on every later event.
- **Fix** (`drainTitles`): the queued title upgrade asked `hostFor("")` — a host started in the
  server's own working directory — to page a session it had never loaded, so `pageView` threw
  `sessionNotLoaded` into a silent catch and every queued upgrade was a no-op. It now pages the
  manager that actually has the session loaded, and leaves the thread owed when none does, so a
  later discovery pass retries. The `loadTranscript` path was already working.
- **Dead code**: dropped unused `execFile` and `promisify` imports, the unreferenced
  `resolveMusePath` (and the `void distro` it carried) and its `resolveMuseInDistro` re-export,
  three doc comments that had drifted onto the wrong symbol, an unused `ArrowsInIcon` import, two
  unused `const d = draft.fold` locals in `fold.ts`, and an unused `INDENTED_CODE` in `math.ts`.
- **UI** (`Transcript.tsx`, `controller.ts`): both Transcript listener effects read the scroll
  callback through a ref, so they stop re-attaching whenever its identity changes; `dispose()`
  now nulls the three timers it cancels, matching the two it already nulled.
- **Verify**: port conflict reproduced live — a second server on a busy port prints the new
  message and exits 1. UI 529/529, web 69/69, daemon 61/61, server 264 pass with the same 10
  known `EPERM` symlink failures as before.

#### CI runs the tests

- **CI** (new `.github/workflows/test.yml`): every workspace suite on push to `main`, on pull
  requests, and by hand. `npm test` at the workspace root builds each package first, so it covers
  the TypeScript too. Until now the only workflow was `release.yml`, which runs no tests.
- **CI** (`release.yml`): the sums step now verifies its own output before publishing — every
  installer must have a line, the line count must match the file count, and `sha256sum --check`
  must pass. The rpm omission that reached v3.3.2 would have failed the build here.

### v3.3.1 — send pinning, shine sweep, top-row tools, open skills

#### Draft tools move to the composer top row

- **UI** (`Composer.tsx`, `TopContextMeter`): templates, polish, schedule, history search and batch queue move from the crowded bottom row to the top toolbar, ahead of the context ring (still last on the right). Menus open downward up there; no behavior changed.
- Tests: none — pure layout move, covered by the UI suite staying green.

#### Active-row shine sweep

- **CSS** (`.row-active::after` + `musecodeicon-row-shine` in `theme.css`): a gold sheen sweeps right to left across the open thread's sidebar row every 3 seconds (sweep then rest, loop restarts invisibly off-screen). Static design untouched; honors reduced-motion.
- Tests: none — pure CSS, verified present in the built bundle.

#### Skills strip opens by default

- **UI** (`FileSkills` in `FilesPanel.tsx`): the docked skills section now starts open (collapsible), loading the catalog on mount instead of first expand.

#### Sends land where they started

- **Fix** (send pinning in `controller.ts`, `Composer.tsx`): switching threads mid-send used to retarget the message — the composer awaited mention reads before sending, and delivery re-read the live route after skill awaits. The destination is now pinned synchronously at send entry (thread id, or new-thread cwd) and threaded through slash, shell, skill and plain paths; fallbacks behave exactly as before when nothing is pinned.
- Tests: 2 new controller cases (mid-flight switch to another thread; home send starting fresh mid-flight).

## v3.4.0 — colours, window memory, honest skills count

### A colour per name: the multicolour pass

One rule everywhere: a name gets a tone, and the same name always gets the same tone. `seedTone(seed)`
(`model/fileicons.ts`) is a thin, lower-cased wrapper over the existing `hashTone`, which returns literal
Tailwind classes from `HASH_TONES` — seventeen chromatic tones, deliberately not built by string
interpolation, because a computed `text-${hue}-600` is invisible to Tailwind's scanner and renders grey.

- **Sidebar** (`Sidebar.tsx`): each project's folder icon and its name share one `folderTone(displayName)`
  colour, so a project reads as a unit instead of a grey row with a grey folder. Each thread title takes
  `seedTone(title)`, so neighbours differ; settled threads keep their muted grey, since a thread that is
  done should recede rather than compete with the live one.
- **Composer top row** (`Composer.tsx`, `attachments.tsx`): the five draft tools and the picker triggers now
  each own a colour — templates amber, polish fuchsia, schedule cyan, sent-prompt search sky, batch queue
  violet, task mode orange, model blue, reasoning effort purple, attach lime. The context ring keeps its own
  pressure scale untouched.
- **Pickers** (`MenuOption` in `overlays.tsx`): gained an optional `tone`, applied to the option's icon and
  name. Task modes take `seedTone(mode)`, models take `seedTone(modelId)` — seeded by id, not display name,
  so two models that share a name still separate, and a tier list reads top-to-bottom as distinct colours.
  The chosen option now wears `data-[state=checked]:bg-accent-text/10`, the same gold wash as the active
  sidebar row, which is the "selector should be gold like the sidebar" requirement: one gold, used for
  every selection in the app.
- **Skills** (`SkillsPanel.tsx`): each skill's puzzle icon takes `seedTone(skill.name)`, the added-folder
  rows take `seedTone(folder)`, row hover/focus became the gold wash rather than neutral `bg-hover`, and the
  `folder` badge is now black on a solid gold chip.
- **Token readouts** (`TelemetryPills.tsx`): every figure in the timing and usage panels, and every model in
  the per-model breakdown, is coloured by its own label, so the column of numbers separates into facts
  instead of one white block.
- **Verification** (demo server, `npx vite --mode demo` on `127.0.0.1:5199`, colours read from computed
  styles rather than eyeballed): sidebar project name and folder icon both `oklch(… 84.4)` yellow for
  `readme-demo`, `oklch(… 211.5)` cyan for `api-server`, `oklch(… 322.2)` fuchsia for `musecodeicon`; six
  consecutive thread titles measurably distinct (84 / 55.9 / 211 / 211 / 181.9 / 163 hues); the seven
  composer triggers distinct (amber 84.4, fuchsia 322.2, cyan 211.5, sky 232.7, violet 293.5, orange 55.9,
  blue 254.6); task modes distinct (violet, cyan, red 13.4, purple 305.5, pink 349.8) with the checked row's
  background `oklab(0.888 … 90 / 0.1)` — gold at 10% — and a gold check glyph; the two demo models distinct
  (emerald 151.7 and fuchsia 322.2) with the same gold checked row; the two demo skills distinct (blue 254.6,
  purple 305.5) and carrying the gold hover class. The gold `Build` selector ring is visible in the screenshot.
- **Not seen on screen:** the gold `folder` chip and the telemetry panel — the demo's skills live outside a
  folder and its token pills are off, so those two are code-verified only.
- Tests: 529/529 UI suite after `npm run build`; no new tests — the change is presentational and the tone map
  is the already-tested one.

### The skills count says what it actually read

- **The lie.** `scanSkillFolder` stopped at `MAX_FOLDER_SKILLS = 1000` in alphabetical order and returned
  only the array, so nothing above it knew the folder continued. A folder of 45,968 skills reported itself as
  "968 skills": 1,000 read, minus 32 whose frontmatter `name` was already taken, printed as if it were the
  total. Everything from `aeonfun-self-improve` to the end of the alphabet was invisible with no sign of it.
- **Server** (`skills.ts`): the scan now returns `SkillScan { skills, entries, truncated }` — how many folders
  the directory actually holds, and whether the cap stopped it early. `limit` became a parameter (defaulting
  to the same 1,000) so the behaviour is testable without building a thousand folders. `scanSkillFolder`
  callers in `server.ts` aggregate that into a `SkillFolderScan { scanned, total, truncated }`, carried on
  every `SkillListing` and exposed as `agentsTotal` / `agentsTruncated` on the folders view.
- **A route that dropped it.** `/api/slash` rebuilt its response as `{ skills, error }`, which would have
  discarded the new field before the browser ever saw it; it now passes `folders` through.
- **UI** (`SkillsPanel.tsx`, `FilesPanel.tsx`): the settings row reads `1,000 of 45,968 scanned` with a warning
  line underneath ("Only the first 1,000 folders are read. 44,968 more were not scanned."), instead of
  "1000 skills". The file panel's skills badge reads `968/45,968`, with the exact split in its tooltip — the
  968 is the deduplicated list length, the 45,968 is what is on disk. Both fall back to the old plain count
  when the server reports no scan (an older server, or a demo fixture).
- **Verification:** `scanSkillFolder` run against the real `~/.agents/skills` through the built module returns
  `{ read: 1000, entries: 45968, truncated: true, unread: 44968 }`. Server tests 265 pass, 10 fail (the same
  Windows `EPERM` symlink cases as before this change), 1 skip; the new case `says when the cap stopped it
  short` passes, as do the extended assertions that a one-skill folder reports total 1 and untruncated. UI
  529/529.
- **Still capped.** This makes the number honest; it does not make the other 44,968 skills usable. Reading
  them all on every listing is what the cap exists to prevent, so lifting it needs a cached index, which is a
  separate change.

### The window remembers where it was

- **Desktop shell** (new `apps/desktop/src-tauri/src/window_state.rs`, wired in `main.rs`): the window's size,
  position, display, maximized and fullscreen state now survive a restart, written to
  `window-state.json` in the app config directory.
- **Why not the window-state plugin.** Tauri's own plugin persists physical pixels. A window captured at
  150% scale therefore reopens as the same number of *logical* pixels on a 100% display, which is 1.5x too
  large — precisely the "always opens wider than the display" symptom. This stores the size in logical
  pixels instead, and clamps it to `monitor size − 24 x 48` (taskbar and frame) with the 880x560 minimum as
  a floor, so no saved state can produce a window bigger than the screen it lands on.
- **Same display.** The monitor is saved by name, with its origin as a fallback for platforms that name no
  monitors, and the window's offset *from that monitor's origin* is what gets restored. A display that
  moved, changed resolution or changed scale still opens the window in the same relative spot; a monitor
  that is gone falls back to the primary, centred. The position is clamped so the title bar can never
  restore above the top edge and a 160x120 strip always stays reachable.
- **Maximized and fullscreen.** Those two flags are saved separately from the geometry, and while either is
  active the geometry is left alone — otherwise quitting from a maximized window would record the screen's
  size as the user's chosen size and the window would never come back small again. They are re-applied last,
  after the size and position, because maximizing resets the geometry.
- **No flash on open.** When a saved placement exists the window is built `visible(false)`, placed, and only
  then shown; without one it opens exactly as before. Every resize and move writes at most once per 700 ms,
  and close or destroy forces the final write.
- **Verification:** `cargo check` clean, and `cargo test` on the desktop crate 13/13. The placement arithmetic
  is a pure `place()` function precisely so it could be tested without a display; its five cases are the bug
  and its neighbours: a 2560x1440 window restored on 1920x1080 comes back 1896x1032 fully on screen; the
  100x80 offset follows its monitor when that monitor moves to x=1920 (window lands at 2020, not 100); a
  saved `y` of −900 is pulled back to 0 so the title bar stays grabbable; a window whose display is gone is
  clamped back within 160px of the screen; a 400x300 window gets the 880x560 minimum.
- **Not run:** the packaged app was not rebuilt or launched here, so the parts that need a real window —
  saving on close, the maximized/fullscreen flags, and the actual reopen on the second display — are
  reasoned from the API contracts, not observed. They need one launch on the two-display machine.

### v3.4.0 shipped

- **Tag `v3.4.0`**, run `46772319425`: guard, desktop-windows, desktop-linux, desktop-macos, notes and checksums
  all green, 12m44s. The guard compares the tag against `tauri.conf.json`, so it is the check that the bump
  reached the file the installer names its artefacts from.
- **16 assets**: universal `.dmg`, `MuseCodeIcon_3.4.0_universal-macos.zip`, `MuseCodeIcon_universal.app.tar.gz`
  (+`.sig`), `MuseCodeIcon_3.4.0_x64-setup.exe` (+`.sig`) and its portable zip, AppImage/deb/rpm (+`.sig`s),
  `latest.json` and `SHA256SUMS`.
- **Checked after publishing, not just the job colours:** `latest.json` reports 3.4.0 for all ten platform
  entries, `SHA256SUMS` holds the nine installers, and the Windows installer downloaded again (29,627,720
  bytes) passes `sha256sum --check` against the published sums. Release notes were generated from the new
  changelog entry and open with "What's new in 3.4.0".
- **README** download links moved from 3.3.2 (where they had been left by v3.3.3) to 3.4.0; the roadmap keeps
  3.3.2 only on its own historical line.

### Review of the shipped code, after v3.4.0

Read back with fresh eyes once the tag was out. Two defects in the window module and two inconsistencies
in the colour pass; all fixed here, none of them in the published v3.4.0 build.

- **Placement mixed pixel spaces.** `place()` took the monitor origin in *physical* pixels and the screen
  size in *logical* ones, then added a logical half-difference to the physical origin and clamped a logical
  extent against it. At 100% scale that is invisible, which is why the tests passed; at 150% it puts the
  window in the wrong place and clamps it to a screen neither the size nor the position of. The whole
  calculation now runs in logical pixels and converts back once, and three tests pin the scaled behaviour:
  a 150% display round-trips a 150,120 physical offset unchanged, a second display at another scale keeps
  its inset, and the screen clamp is measured in logical pixels at any scale.
- **A destroyed window overwrote its own save.** `CloseRequested` correctly records `maximized: true`, then
  `Destroyed` fires and saves again — where `is_maximized()` fails and `unwrap_or(false)` wrote `false` over
  it, losing exactly the state the feature exists to keep. `save()` now writes nothing when the window will
  not report its state, and the `Destroyed` arm is gone: the close handler already runs first on every
  platform, and `Destroyed` only has the server-kill job left.
- **Duplicated restore.** The no-monitor branch repeated the same two flag lines; both branches now call one
  `restore_flags()`.
- **Colour keyed two ways.** The model breakdown seeded its tone from `model.name` while the picker seeded
  from `modelId`, so one model could be two different colours depending on where you looked. Both key on the
  id now.
- **Shade drift.** The eight composer tints used `text-*-500` where the shared `TONES` palette uses 600 for
  light and 400 for dark; moved to 600 so the toolbar matches every other colour in the app.
- **Deliberately not changed:** the three cheap `folderTone()` calls in the project header (pure map lookups,
  a variable would not read better), the per-icon literal tints (a central map would hide them from the JSX
  that uses them), and the 700 ms write throttle (crash safety for a file rewritten on every drag).
- **Verification:** `cargo test` on the desktop crate 16/16, including the three new scaled-display cases;
  UI build clean and 529/529. **Not run:** the packaged app, so the maximized-on-quit path and the second
  display are still reasoned from the code rather than observed.

### Skill search in the docked skills strip

- **UI** (`FileSkills` in `FilesPanel.tsx`, `WorkspaceSkills` in `SkillsPanel.tsx`): the strip's header gains a
  search button after the icon, "Skills" and the count. It opens an input in place (focus on open, Escape or
  the button again closes it and clears the text) rather than a second panel. The header had to stop being one
  big `<button>` for that: a nested button is invalid, so the toggle now owns the icon, label, count and caret,
  and the search sits beside it.
- **What it matches:** name, display name and description, case-insensitively, so "diff" finds `/review`
  through its description and "rel" finds `/release` through its name. An empty result says which query found
  nothing. Opening the search expands a collapsed strip first, since filtering a hidden list would look broken.
- **Scope, stated plainly:** this filters the catalog the app has loaded — today the 968 the capped scan
  returns. It does not reach the other 44,968, which is the index work that was started and then stopped. The
  two are independent: the search is useful now, and it will search the whole index once one exists.
- **Verification:** demo at `127.0.0.1:5199`, driven through the page: the strip renders `Skills 2` + a search
  button; opening it gives an input labelled "Search skills by name"; "rel" reduced the list to `/release` and
  "diff" reduced it to `/review` (a description-only match). UI build clean, 529/529. The ThreadView skills
  menu shares `WorkspaceSkills` and passes no query, so it is unchanged.

### Every skill folder is now reachable, one page at a time

- **Why not an index.** A background copy of all 45,968 skills would be ~50 MB of JSON to keep fresh and
  would still need paging to display. `readdir` already returns all 46,000 names in well under a second, so
  the folder can be sliced on demand instead: no cache file, nothing to invalidate, and a page costs the
  same wherever it falls.
- **`scanSkillPage(dirs, offset, limit, q)`** (`skills.ts`) lists the visible subfolders of every scanned
  dir, sorts them into one ordered list, and reads only the SKILL.md files inside the requested slice. It
  reports `total` (always exact — it counts folders, never the page), `next` (offset for the next page, null
  at the end) and `examined`. A search scans forward until it has `limit` matches, capped at 20,000 folders
  so it answers instead of stalling.
- **Route:** `GET /api/skills/page?cwd=&offset=&limit=&q=`, limit clamped to 1–500 (default 200).
- **The strip** (`WorkspaceSkills`) now pages: 200 at a time, appending as its end scrolls into view, with
  `2 of 2 skills` / `N of 45,968 skills` above the list and "End of list" when it runs out. A new search
  starts again from the first page. The search runs on the server over every folder, so it is not limited to
  what has been scrolled — the previous client-side filter only ever saw the loaded slice.
- **The badge** now shows the machine's real count (`45,968`), not the deduplicated slice the slash list
  holds; the tooltip says how many are loaded here and that scrolling loads more.
- **Measured on this machine** (45,968 folders, through the built module): page at offset 0 = 80 ms, offset
  1,000 = 76 ms, offset 45,000 = 67 ms, each returning 200 skills with `total: 45968`; a `security` search
  returned 20 matches in 88 ms having examined 272 folders. Page 226 costs what page 1 costs.
- **Tests:** server 278 (267 pass, the same 10 Windows `EPERM` symlink failures, 1 skip), including `pages
  through every folder without reading them all` (offsets 0/1/2, an empty folder ending the list) and
  `searches every folder, not only the page in view`; UI 529/529.
- **Still true:** the composer's `/` menu keeps its own bounded list from `/api/slash` (968 here) and does not
  page. The picker in the skills strip is the surface that reaches everything.
- **Seen on screen** (demo): `2 of 2 skills`, both rows, "End of list". The 45,968-folder paging was
  driven through the module, not the running app.
- **A search never implies it saw the whole machine.** The old line read `1 of 2 matches`, which looks like a
  statement about every folder. It now reports what was actually opened: `1 match in 272 of 45,968 folders
  searched`. When the scan hits its 20,000-folder budget instead of the end of the folder, the strip adds
  `The search stopped after 20,000 of 45,968 folders, so a match could still be in the 25,968 it did not
  read. Scroll for more, or add more of the name`, and the sentinel says `Scroll to search the next folders`
  rather than "End of list". An empty answer is worded the same way: `No match for "zzz" in 2 folders
  searched`, or `in the first 20,000 of 45,968 folders searched` when the budget stopped it early.
- **`scanSkillPage` reports `capped`** — true only when the budget, not the end of the folder, ended the
  page — so the strip is told the answer is partial instead of assuming either way, and the 20,000 is never
  duplicated as a literal in the UI. Its `budget` argument exists so a test can prove the flag on three
  folders instead of twenty thousand. On this machine a `security` search came back with `capped: false`
  after examining 272 folders; a 50-folder budget on the same search returned 2 matches, `examined: 50`,
  `capped: true`.
- **Seen on screen** (demo, with a stubbed capped response, then reverted): `1 match in 1 of 2 folders
  searched`, the warning sentence, `End of matches in 1 folder`; and for nothing found, `No match for "zzz" in
  2 folders searched`.

### A skill index, so one search covers all 45,968 at once

- **Why the paged scan was not enough for search.** Slicing folders per request keeps browsing cheap, but
  a search still had to stop at 20,000 folders so it could answer in about 90 ms — a real limit on a folder
  that holds 45,968. Reading every SKILL.md once, in the background, is the only way to answer a question
  about all of them instantly.
- **`packages/server/src/skillIndex.ts`.** `SkillIndex` lists every folder once and reads each SKILL.md with
  sixteen readers in flight, keeping folder order by writing into a slot per entry. The finished index is
  published in a single assignment, so a reader never sees a half-built one, and it is written atomically
  (temp file, then rename) to `<data dir>/skill-index.json` — nothing on disk if the server was started with
  `:memory:`. The cache is trusted for fifteen minutes; after that, or when the folder list changes, the next
  ask rebuilds it behind the request while the old copy keeps answering.
- **Endpoints.** `GET /api/skills/index` reports `state`, `scanned`, `total`, `complete`, `indexedAt` and the
  cache path, and *asking starts the build*, so a fresh install pays for the scan only when someone opens the
  strip. `GET /api/skills/search?q=&offset=&limit=` pages through matches across the whole index; with
  nothing built yet it answers from a live scan and says `source: "scan"` instead of pretending.
- **Measured on this machine** (45,968 folders, through the built module): indexed in **2.4 s**, with
  `scanned: 45968`, `total: 45968`, `complete: true`; the cache is **26.1 MB** and a second start read it in
  **109 ms**. `mcd-event-radar` matched once across all 45,968 folders, `zzzznotathing` matched nothing with
  `complete: true`, and `security` returned its 200 (the page size) with `next: 200`.
- **The strip's labels are the same ones, now over the whole folder.** A search reads
  `1 match in 45,968 of 45,968 folders searched` with no caveat, because the index really did read them; a
  partial index says `45,000 of 45,968` and keeps the truncation note. While a build is in flight the strip
  adds `The skill index is still being built, so this search read the folders directly.` Browsing still pages
  `/api/skills/page`, and the badge still shows the on-disk total from the catalog scan.
- **Tests:** two more server tests — one drives `SkillIndex` over a temp tree (build, search, cache
  round-trip on a second instance, rebuild when a folder is added), one drives the routes (status polls to
  `ready`, then a search answering `source: "index"`, `complete: true`). Server 281 with the same 10 Windows
  `EPERM` failures and 1 skip; UI 529/529; both packages typecheck.
- **Seen on screen** (demo, standing in for the index): `1 match in 2 of 2 folders searched`, `End of matches
  in 2 folders`, `No match for "qqq" in 2 folders searched`, and browsing unchanged at `2 of 2 skills`. The
  45,968-folder index was measured through the module, not by opening the real strip.

## v3.4.1 — the skills index, a paged picker, window restore on scaled displays

Five commits past the v3.4.0 tag: the review fixes that were finished after it shipped, the strip's search,
its paging, the index behind that search, and the honest partial-search wording.

- **Window restore** (`fb8617b`): `place()` runs entirely in logical pixels, the screen clamp is measured in
  the same space, `save()` writes nothing when the window will not report its state, and the duplicated
  no-monitor branch calls `restore_flags()`. 16/16 cargo tests, including three scaled-display cases.
- **One colour per model** (`fb8617b`): the usage breakdown keys on `modelId`, as the picker always did, and
  the composer tints use the shared 600 shades.
- **Skills search** (`3dda95a`, `0591356`, `b05eaf2`, `b645115`): a search box in the strip's header, then
  paging through all 45,968 folders 200 at a time, then a whole-folder index built in the background and
  cached on disk, and a count that says how many folders were really read.
- **Measured on this machine:** index of 45,968 folders built in 2.4 s, cache 26.1 MB, second start 109 ms;
  `mcd-event-radar` found across all of them; a page at offset 45,000 costs what page 1 costs (67 ms).
- **Version:** 3.4.1 in all eight manifests plus `Cargo.toml`/`Cargo.lock` and `tauri.conf.json`; changelog
  entry added (the UI test fails without one). README download links moved to 3.4.1, roadmap gained a line.
- **Verification before tagging:** UI build clean, 529/529 including the changelog-in-step test; server build
  clean, 281 tests with the same 10 Windows `EPERM` failures and 1 skip.

### v3.4.1 shipped

- **Tag `v3.4.1`**, run `46785195725`: guard, desktop-windows, desktop-linux, desktop-macos, notes and
  checksums — all six green, the Windows build in about 13 minutes, the whole run about 18.
- **16 assets**: `MuseCodeIcon_3.4.1_universal.dmg`, `MuseCodeIcon_3.4.1_universal-macos.zip`,
  `MuseCodeIcon_universal.app.tar.gz` (+`.sig`), `MuseCodeIcon_3.4.1_x64-setup.exe` (+`.sig`) and its
  portable zip, AppImage/deb/rpm (+`.sig`s) with the Linux portable zip, plus `latest.json` and `SHA256SUMS`.
- **Checked after publishing, not just the job colours:** `latest.json` reports `version: 3.4.1` for all ten
  platform keys; the downloaded `MuseCodeIcon_3.4.1_x64-setup.exe` hashes to
  `18cb0132…761955`, exactly what `SHA256SUMS` carries; the release body opens with "What's new in 3.4.1" and
  the notes above.
- **README** download links moved to 3.4.1 and the roadmap gained a line; both were in the release commit, so
  the tag carries them.

## v3.4.2 — the skills badge counts every folder

- **Reported:** the badge beside Skills still read 968 on a machine holding 45,968 skill folders.
- **Cause:** it showed the folder scan's total only when that scan reported itself as *capped*, and fell
  back to the loaded list's length otherwise — and 968 is exactly that length after 32 duplicate frontmatter
  names were dropped.
- **Fix** (`c120d24`): the badge uses the scanned folder total whenever the server reports one, whatever the
  truncation flag says, and the tooltip carries the loaded count ("45,968 skill folders scanned on this
  machine; 968 loaded into this list so far"). It only falls back to the list length when there is no folder
  scan at all, as in the demo.
- **Seen on screen** (demo, with a stubbed scan of 45,968 and a two-skill list): badge `45,968` and that
  tooltip, then the stub removed and the badge back to `2` with no tooltip. UI build clean, 529/529.
- **Version:** 3.4.2 in all eight manifests, `Cargo.toml`, `Cargo.lock` (the app package line, not the
  `async-lock 3.4.2` dependency that already carried that number) and `tauri.conf.json`; changelog entry
  added; README links and roadmap moved on.
- **Shipped:** tag `v3.4.2`, run `46788967868` — guard, Windows, Linux, macOS, notes and checksums all green,
  about 17 minutes. 16 assets again. `latest.json` reports `version: 3.4.2`; the downloaded
  `MuseCodeIcon_3.4.2_x64-setup.exe` hashes to `caa73521…b437a`, exactly what `SHA256SUMS` carries; the
  release body opens with "What's new in 3.4.2" and the badge note.

## Skill routing loads only the skill a prompt names

- **Reported:** a boarding-pass build sent with an unrelated skill's instructions — "constraint-driven
  development", which is about quality-gate interviews — and the reporter said it happens with other prompts
  too.
- **Cause.** `routeSkill` scored every prompt against every folder skill's *description* plus its name, and
  accepted a winner with two shared words anywhere (`bestMatches >= 2`, `bestScore >= 2`, margin `1.5`).
  Descriptions are prose written for the model: with 968 folder skills loaded, almost any sentence shares two
  words with something, so something nearly always won — and the winner was whichever description happened to
  share the rarest pair. That is how "build a boarding pass app" reached a quality-gate skill.
- **Fix** (`slash.ts`): only names route, and only as a whole phrase. Every candidate name — frontmatter
  `name`, display name, the id's last part — is normalised to words (`docker-compose` → `docker compose`) and
  must appear in the prompt as that ordered phrase. Longest matching name wins; a tie sends the prompt plain.
  Descriptions are not read at all.
- **Two guards after the first rewrite.** Matching single *words* still let `interview-me` fire on the word
  "interview" (it collapses to one word once two-letter parts are dropped), so matching became whole-phrase.
  And a folder skill literally named `make` fired on "make the sidebar blue", so a bare instruction verb
  (`make`, `build`, `write`, `add`, `fix`, …) never routes on its own; topic words such as `review`, `deploy`
  and `test` still do.
- **Measured against this machine's 45,968 folders** (index built in memory, real `routeSkill`):
  `build me a boarding pass app with a QR code and seat selection` → **plain**; `add a boarding pass preview
  screen with a barcode` → plain; `make the sidebar blue` → plain; `help me debug this stack trace` → plain;
  `design a quality gate interview flow` → `quality-gate`, which the prompt names; `use mcd-event-radar for
  this` → `mcd-event-radar`. `cut a release and write the notes` stays plain because **40** folders hold a
  skill named `release` — an ambiguous name sends no skill rather than a guess.
- **Tests:** the routing block in `slash.test.ts` was rewritten around names, with the reported prompt as a
  regression case, phrases-vs-words, the `interview-me` case, the `make` case, longest-name preference, and a
  tie; 530/530 pass, UI build clean.
- **Unreleased:** committed after v3.4.2, so it needs a 3.4.3 to reach anyone.

## Pasted links stay as pasted

- **Reported:** pasting a link into the composer rewrote it to `[title](url)` when the fetched title
  arrived, clobbering the prompt being written around it.
- **Fix** (`Composer.tsx`): the lone-URL unfurl branch is gone — lone links paste exactly as copied
  (single-line, so the code fence never claims them). URL-over-selection and code fencing are untouched.
- **Dead stack removed with it**: `controller.linkTitle`, `client.linkTitle` (interface, web, demo),
  `POST /api/link-title`, `linkTitle.ts`, `linkTitle.test.ts`, the route and controller cases. `isBareUrl`
  stays for the selection branch.
- **Tests:** UI/server/web suites green after removal (controller file 172/172, zero link-title references
  outside history); server keeps only the 10 known Windows EPERM file/undo failures.
- **Unreleased:** needs a 3.4.3 to reach anyone.

## Queue reorder drops by midpoint, drags cannot leak

- **Reported:** grabbing a queued message's grip and moving it still did not work properly.
- **Cause.** Drops only ever meant "before the row under the pointer", so dragging a message down onto the
  next row silently did nothing — the gold line promised a move it never made, and in a two-message queue the
  28px end zone was the only downward path. Separately, a release outside the window leaked the drag session,
  so the next grab double-drove against stale listeners.
- **Fix** (`QueuedList`, new `model/queue.ts`): the pointer's half of the row decides — top half lands before,
  bottom half after — with a matching gold line above or below each row; the drop math (`queueDropIndex`) is
  unit-tested instead of eyeballed. The grip now captures the pointer so a release anywhere still ends the drag,
  and cancelled gestures cancel instead of dropping.
- **Tests:** 5 new `queue.test.ts` cases (up, down, no-op drops, end, unknown rows); UI suite 534/534.
- **Unreleased:** needs a 3.4.3 to reach anyone.

## Composer sends queue first, then deliver

- **Reported:** switching threads right after sending could land the message in the new thread instead of the
  one it was sent from — still seen on 3.3.3, which already pins every send path at send time.
- **Audit:** every `send`/`deliver`/`sendToThread` path resolves its destination synchronously or from a pinned
  id (composer, chips, review, batch, scheduled, edits, retries, slash, shell, skill, goal); the only unpinned
  call was message-edit save, which can only be clicked while viewing its own thread — now pinned too. No live
  leak found on current code, but any future route-read-after-await would reopen the class.
- **Fix** (`controller.queueSend`, Composer): thread-view submits enqueue synchronously — the echo lands before
  the call returns — and deliver in the background in submit order down a per-thread chain. The destination is
  captured at submit, so thread switches cannot retarget it; mention reads moved into the job with the pinned
  cwd. New-thread sends keep the direct path.
- **Echo adoption** (`sendToThread`, `fold.matchEcho`): delivery adopts its queued echo by id instead of adding
  a row; a row lifted first (edit, reorder, send-now) skips delivery instead of double-sending; not-yet-sent
  echoes are invisible to stream matching and survive reloads. Failures hand text and files back to the thread's
  composer.
- **Follow-up:** chips send through the same queue with no mention scope, so a chip still sends exactly as
  written while composer sends resolve mentions against the pinned folder.
- **Tests:** 8 new controller cases (instant queue + mid-flight switch, queued-behind-running, FIFO +
  double-submit, failure handoff, pre/mid-send lift, no-double-echo, chips-as-is vs mentions) and 1 fold case;
  UI 543/543, web 69/69, server unchanged (10 known EPERM).
- **Unreleased:** needs a 3.4.3 to reach anyone.

## v3.4.3 — sends queue first, skills load only by name

- **Ships:** name-only skill routing, verbatim pasted links, midpoint queue drops with leak-proof drags, and queue-first composer and chip sends (the four sections above).
- **Version:** 3.4.3 in all eight manifests, `Cargo.toml`, `Cargo.lock` (the app package line) and `tauri.conf.json`; changelog entry added; desktop and root README links and roadmap moved on.

### v3.4.3 shipped

- **Tag `v3.4.3`**, run `46900624502`: guard, desktop-windows, desktop-linux, desktop-macos, notes and
  checksums — all six green first try, about 23 minutes end to end.
- **16 assets**: `MuseCodeIcon_3.4.3_universal.dmg`, `MuseCodeIcon_3.4.3_universal-macos.zip`,
  `MuseCodeIcon_universal.app.tar.gz` (+`.sig`), `MuseCodeIcon_3.4.3_x64-setup.exe` (+`.sig`) and its
  portable zip, AppImage/deb/rpm (+`.sig`s) with the Linux portable zip, plus `latest.json` and `SHA256SUMS`.
- **Checked after publishing, not just the job colours:** `latest.json` reports `version: 3.4.3` for all ten
  platform keys; the downloaded `MuseCodeIcon_3.4.3_x64-setup.exe` hashes to
  `6f513829…b610ea6c`, exactly what `SHA256SUMS` carries; the signature is the author's cert (self-signed root,
  as documented); the release body opens with "What's new in 3.4.3" and the notes above.
- **README** download links moved to 3.4.3 (desktop and root — the root page was still on 3.3.2) and the roadmap
  gained a line; all in the release commit, so the tag carries them.

## Skills strip: search left, steady results

- **Reported:** the search icon sat right of the collapse caret, and typing in skill search flickered — the list
  collapsed to a line and back on every keystroke, and empty results blanked the strip.
- **Cause.** `WorkspaceSkills` cleared its list on every keystroke and fired one search per key with no debounce;
  overlapping requests were dropped by a shared busy flag with no retry, so fast typing could also strand wrong
  or empty results.
- **Fix** (`SkillsPanel.tsx`): searches debounce 160ms like the file search, the old list stays up with a Loading
  note until the answer lands (a generation guard drops stale responses), and loading/empty/error states hold a
  fixed height instead of collapsing. Paging reads the shown list's query. Header reordered: search icon left,
  collapse caret right.
- **Checked:** full `FilesPanel.tsx` skim — tree, viewer, tabs and menus use guarded loads and stable empty
  states; nothing else in the flicker class. `FileView` remounts per file, so its preview/source default holds.
- **Tests:** UI suite 543/543 green; component behavior has no DOM harness, so verified by build plus the traced
  state machine.
- **Unreleased.**

## Follow-up chips carry detail, and parse what the model writes

- **Reported:** a `[suggest]` bracket block showed raw mid-reply but its suggestion never became clickable; chips
  were too short, with no preview of what a click sends.
- **Cause.** The parser required exact-case `[SUGGEST]...[/SUGGEST]` with a closing tag, so any variant failed
  both parsing (generic fallback chips instead) and stripping (raw block left standing) — reproduced: lowercase
  and unclosed blocks parsed to `[]`. Streaming entries rendered raw, and duplicate lines shared one React key.
- **Fix** (`suggestions.ts`, `Transcript.tsx`): parsing is case-insensitive and reads an unclosed block to its end
  (a lone tag mention stays prose); streaming replies strip the block as it arrives; read-aloud and copy use the
  stripped reply; duplicate chips key by label and position.
- **Richer chips:** each line is now `Short label | full detailed follow-up` — the chip shows the label, hovering
  previews the full prompt, clicking sends it, the pencil edits it. Plain lines without a pipe send as before.
  The prompt suffix asks for detailed, thread-specific follow-ups.
- **Tests:** suggestion suite rewritten to the label/full shape plus lowercase, unclosed, lone-mention, and cap
  cases; UI 548/548.
- **Unreleased.**

## Follow-up chips gray out once sent

- **Reported:** clicked suggestions looked untouched, so sent and unsent chips were indistinguishable.
- **Fix** (`Transcript.tsx`): each chip dims once its full prompt appears in the thread's sent prompts — which
  include unsent echoes, so it grays the instant it is clicked (or sent via the pencil path) and stays gray
  across reloads, with no new state. Clicking again still re-sends.
- **Tests:** UI 548/548 green; the data contract (unsent echoes in history) was already pinned, the component
  wiring has no DOM harness.
- **Unreleased.**

## Queue list caps at five rows, then scrolls

- **Reported:** clicked suggestions piled up without bound and squeezed the transcript until the chat was unreadable.
- **Fix** (`QueuedList`): the list holds five rows at most; the sixth scrolls inside the list instead of growing it.
  Fewer rows still shrink to fit — no wasted space.
- **Tests:** UI 548/548 green (layout-only change, verified by build).
- **Unreleased.**

## Changed-files and terminal cards sit just above the composer

- **Reported:** the dock cards above the composer crowded the transcript; files-changed and terminal belonged at the
  bottom with the stats above them.
- **Fix** (`ThreadView` dock): ChangedFiles and TerminalCard moved below TelemetryPills, keeping their relative
  order — queue, running tasks, goal, plan, monitors and stats all stay where they were.
- **Tests:** UI 548/548 green (layout-only change, verified by build).
- **Unreleased.**

## Starter prompts gray out once tapped

- **Reported:** tapped starters looked untouched, like follow-up chips did before they dimmed on send.
- **Fix** (home screen and empty-thread view): starters only fill the composer, never send, so each view tracks
  tapped prompts locally and dims them — both views only exist while nothing was sent yet, so the state cannot
  go stale.
- **Tests:** UI suite green (component-only change, verified by build).
- **Unreleased.**

## Follow-up chips send once

- **Reported:** nothing stopped a clicked suggestion from being sent again.
- **Fix** (`Transcript.tsx`): a sent chip's send button is guarded (aria-disabled, "Already sent", no hover lift)
  while the pencil and the hover preview keep working; a same-tick double click still dies earlier in the send
  queue's dedupe.
- **Tests:** UI suite green (component-only change, verified by build).
- **Unreleased.**

## Selected sidebar rows lose the gold edge bar

- **Reported:** the selected menu item showed a yellow curve hugging its left edge; only the moving gold sheen
  should mark it.
- **Cause.** `.row-active` painted an inset 3px gold shadow, which follows the row's rounded corners — the curve.
- **Fix** (`theme.css`): the inset bar is gone from both the nav items and the thread rows; the gold wash and the
  shine sweep are untouched.
- **Tests:** web frontend build passes; the shipped CSS holds no inset bar and still holds the shine keyframes.
- **Unreleased.**

## Full-codebase debug sweep

- **Method:** three read-only reviewers (UI model, UI components/web, server/daemon/desktop) reported 36 findings;
  every one was re-verified against the code by hand before touching anything. Clippy clean, no lint configs exist
  (only the test workflow gates merges).
- **Fixed, UI model:** handoff import survives code fences and oversized exports (shrink-before-serialize, last
  fence wins); malformed location hashes land home instead of crashing; plan-usage ties keep the first reading
  like the server; watching threads rejoin the by-status sidebar; refresh() rejects so callers report failures
  (background paths use a quiet wrapper); notifier permission failures stay silent; failed scheduled sends hand
  text back to the composer; approval restore keeps a fresher streamed request; tracked cancel stops waiting even
  when the work ignores the signal; side-of-side chats stay visible as roots; title PATCHes share one chain.
- **Fixed, UI components:** syntax verdicts retire on new edits; terminal follow-up scrolls only its own list;
  goal drafts read the composer field, not the first textarea; OMP imports apply only to the shown range; preview
  URLs are released for over-cap and unmounted trays; the lightbox traps and restores focus; clipboard failures are
  caught; the project picker holds IME compositions; math chunks retry per message; the bulk bar counts live
  threads; demo interrupts stay in their own thread.
- **Fixed, server/desktop:** attachments validate media types and serve non-viewables as bytes with nosniff/CSP;
  malformed URLs and cookies answer 400/401; refused clones report 400; the skill index validates its whole cache;
  file routes refuse unresolvable folders instead of serving the daemon's neighborhood; Python checks compile
  without writing bytecode (`-B` was proven ineffective first); unsatisfiable ranges answer 416; the Node
  sidecar verifies cached archives via a hash sidecar (offline-safe); WSL refuses named accounts loudly; hosts
  merge Windows spelling variants.
- **Deliberately not done:** Tauri loopback pinning (real but low-severity, unverifiable without a live browser,
  risky on the critical path); cross-origin fetch credentials (unverifiable here, incomplete alone); lightbox
  scroll-lock (minor); submit-path URL revokes (needs an echo-lifecycle design — tracked as known).
- **Tests:** UI suite green with 12 new cases; server 277 pass with 10 new cases (the 10 EPERM file-viewer
  failures are pre-existing Windows-only setup issues, unchanged); web 69/69; daemon 61/61. Range and Python
  behavior also verified live against the real code paths.
- **Unreleased.**

## Package-by-package audit

Every package reviewed for defects after the debug sweep; route, module and
test coverage mapped per package, gaps closed with tests, one real bug fixed.
- **Daemon:** clean on re-read. All five source modules have test files
  (61/61 green). `setProjectOrder`/`setPinned` are single-statement SQL with no
  branch logic, so no tests were added for them.
- **Server:** all 53 routes mapped against the suite; 6 had no direct test.
  Added 4 route tests (`/api/skills/page` paging and search, `/api/files/open`
  opener wiring plus a 403 escape refusal, `/api/models` bare and
  session-scoped, `/api/worktrees/prune` empty/SSH refusals that never spawn
  git) and a CLI `--help` spawn test. `/api/projects/order` and
  `/api/projects/pin` are thin forwards over the single-statement store calls
  above, reviewed and left untested. Full suite: 282 pass; the 11 file-viewer
  failures are the known Windows-only EPERM symlink setup issue (verified
  EPERM again, unrelated to these changes).
- **UI:** model layer already covered; closed the pure-function gaps with an
  `externalHref` test (outside links pass, `javascript:`/`data:`/`file:` and
  same-origin links stay inside) and a `highlightCode` test proving the
  highlighter escapes markup at all three `dangerouslySetInnerHTML` sites.
  Reviewed every other untested pure module (dictation, speech, sampled,
  clipboard, lazy, icons, math config): no defects — the dictation
  `true`-on-mic-failure return is correct because its `onError` callback
  already reported the specific failure, and a NaN speech rate is unreachable
  through JSON settings. Scanned all components for missing list keys and
  unbalanced listeners: clean (contributor model ids are distinct, so picker
  values stay unique). Suite: 564/564.
- **Web:** read `Connect.tsx`/`main.tsx`, reviewed the demo client (scripted
  playback, type-checked). **Fixed:** `asOrigin` accepted `box:3127` as scheme
  `box:` and produced a garbage origin, so the most likely typo got a generic
  "could not reach" instead of the "does not look like a URL" message; only
  http/https with a host pass now. Exported `asOrigin` with a test. Suite:
  71/71.
- **Desktop:** read the boot/close/navigation paths in `main.rs`,
  `window_state.rs` (8 arithmetic tests) and the `redraw.rs` unsafe blocks
  (null-checked callbacks, poison-tolerant locks, no unwrap/panic): no
  defects. Reviewed `bundle-server.mjs`/`fetch-node.mjs` (checksum-verified
  sidecar, pinned tar, loud failures). Rust: 16/16.
- **Root:** no `bridge-gui/` directory exists (stale path; the bridge is the
  server package). `tsconfig.base.json` is strict; UI overrides the module
  system correctly. CI (`test.yml`) runs every workspace suite on Ubuntu, so
  all new tests are gated — except the Rust tests, which no workflow runs
  (release only compiles). Wiring them in needs the Rust toolchain plus
  Tauri's Linux system deps in CI; recommended, not done in this pass.
- **Unreleased.**

## v3.4.4 — Connect address check, thirty sweep repairs

- **Ships:** the Connect screen rejecting scheme-less daemon addresses, and the
  thirty debug-sweep repairs (failed/scheduled sends handing text back,
  watching sidebar, retiring syntax verdicts, caught clipboard failures,
  verified Node sidecar and the rest — see the sweep section above).
- **Version:** 3.4.4 in all eight manifests, `Cargo.toml`, `Cargo.lock` (the app package line) and `tauri.conf.json`; changelog entry added; desktop and root README links and roadmap moved on.

### v3.4.4 shipped

- **Tag `v3.4.4`**, run `47122840809`: guard, desktop-windows, desktop-linux, desktop-macos, notes and
  checksums — all six green first try.
- **16 assets**: `MuseCodeIcon_3.4.4_universal.dmg`, `MuseCodeIcon_3.4.4_universal-macos.zip`,
  `MuseCodeIcon_universal.app.tar.gz` (+`.sig`), `MuseCodeIcon_3.4.4_x64-setup.exe` (+`.sig`) and its
  portable zip, AppImage/deb/rpm (+`.sig`s) with the Linux portable zip, plus `latest.json` and `SHA256SUMS`.
- **Checked after publishing, not just the job colours:** `latest.json` reports `version: 3.4.4` for all ten
  platform keys; the downloaded `MuseCodeIcon_3.4.4_x64-setup.exe` hashes to
  `b8a25264…3059cc76`, exactly what `SHA256SUMS` carries; the signature is the author's cert (self-signed root,
  as documented); the release body opens with "What's new in 3.4.4" and the notes above.
- **README** download links moved to 3.4.4 (desktop and root) and the roadmap
  gained a line; all in the release commit, so the tag carries them.

## README screenshots recaptured

- All four `docs/assets` shots retaken from the current build at 1920x1230 via
  demo mode and CDP: home, thread (work log expanded, files panel open with
  `greeter.py` in the viewer, skills strip), usage and settings. Thread caption
  updated in both READMEs to match.

## Router providers: LM Studio and any OpenAI-compatible endpoint

- Captured Muse's provider wire format instead of guessing it: `--base-url`
  pointed at a local logger showed `POST /responses` in the OpenAI Responses
  shape (`input[]`, `instructions`, namespaced `tools`, `reasoning`, SSE out).
  Two rejected attempts taught the rest: a 200 body with no frames is
  `non_sse_response_body`, and frames Muse cannot deserialize are `decode` —
  the `response` object must carry every field. The accepted sequence
  (`wire_events_seen: 9`) is in `docs/PROTOCOL.md` with the full transcript.
- `packages/server/src/providers.ts`: router profiles, URL safety (loopback or
  private http, https elsewhere, no credentials in the URL), `providers.json`
  with one `.bak` and atomic writes, and the picker gate (configured, enabled,
  healthy — all three, or the router is not in the picker at all). LM Studio's
  CLI is driven for status, start and load.
- `packages/server/src/providerAdapter.ts`: the 127.0.0.1 adapter. Responses to
  Chat Completions and back, including namespaced tool flattening, tool-call
  streaming, `function_call_output` mapping, a whole-body fallback for servers
  that ignore `stream`, and `response.failed` instead of forwarding when no
  router is active.
- Routes: `GET/POST /api/providers`, `DELETE /api/providers/:id`,
  `POST /api/providers/:id/test|models`, `POST /api/providers/switch`,
  `GET /api/router/status`, `POST /api/router/start`.
- `muse serve` gets `--base-url` only when a router is active, so Meta stays the
  default, needs no restore step, and nothing here writes Muse's settings.json
  or touches its login.
- Settings gains a Router providers section (add, test, enable, switch, remove,
  start LM Studio); the model picker renders one column per qualifying router
  with Meta always first, plus an offline banner with a one-click return to
  Meta that keeps the draft.
- Tests: `packages/server/test/providers.test.ts`, 25 cases — URL safety, the
  gate in every combination, backup on overwrite, translation, and the adapter
  against a fake upstream. Suites after the change: UI 564/564, web 71/71,
  server providers 25/25, Rust 16/16.
- `scripts/verify_providers.mjs` (per-check PASS/FAIL, non-zero exit) and
  `scripts/rollback_providers.mjs` (restore `.bak`, clear the active router,
  re-check that Muse still resolves to Meta).
- CI now runs the Tauri crate's 16 Rust tests on windows-latest; before this
  they ran nowhere, since release.yml only compiled on a tag.

## v3.5.0 — router providers, every skill in the library

- **Ships:** router providers (the section above) and `/skill` across the whole
  library with the new index refresh.
- **`/skill` past the catalog cap.** The `/api/slash` catalog still scans the
  first 1,000 folders, which is enough for the strip; `/skill <name>` and
  `/<name>` now fall back to the whole-folder `SkillIndex` when the catalog
  misses, and the body is served from the same index. `GET /api/skills/matches`
  (bounded to 3,000 folders per query) and `GET /api/skills/lookup` back the
  composer and the controller.
- **Composer.** Typing `/skill <q>`, or `/<q>` for the bare form once two
  letters are in, searches the index after 140 ms, merges matches into the
  menu, and keeps the menu in a loading state instead of declaring the command
  unknown while the answer is in flight.
- **Refresh without rescanning.** `SkillIndex` stamps the sorted folder names
  into a sha1 signature; `ensure()` re-lists folders at most every 30 s and
  rebuilds only when the signature changes, reusing every unchanged folder.
  Installing a folder reads only that folder; the daily `INDEX_TTL_MS` refresh
  (24 h) is the one full read, and it is what picks up edits inside a skill.
  The cache shape went to version 2, so a 3.4.x cache rebuilds once. Two
  concurrent requests share one `readdir` pass. An unchanged library therefore
  costs one directory listing, with no SKILL.md opened.
- **Version:** 3.5.0 in all eight manifests, `Cargo.toml`, `Cargo.lock` (the
  app package line) and `tauri.conf.json`; changelog entry added; desktop and
  root README links, feature list and roadmap moved on.
- **Verification before tagging:** server build clean, skill/slash tests 43/43,
  full server suite 308 pass with the 11 known Windows `EPERM` symlink
  failures; UI 565/565; web build clean.

### v3.5.0 shipped

- **Tag `v3.5.0`**, run `47576882775`: guard, desktop-windows, desktop-linux, desktop-macos, notes and
  checksums — all six green first try. Windows built first; macOS and Linux ran in parallel after it.
- **16 assets**: `MuseCodeIcon_3.5.0_universal.dmg`, `MuseCodeIcon_3.5.0_universal-macos.zip`,
  `MuseCodeIcon_universal.app.tar.gz` (+`.sig`), `MuseCodeIcon_3.5.0_x64-setup.exe` (+`.sig`) and its
  portable zip, AppImage/deb/rpm (+`.sig`s) with the Linux portable zip, plus `latest.json` and `SHA256SUMS`.
- **Checked after publishing, not just the job colours:** `latest.json` is version 3.5.0 with all ten
  platform keys, every URL under `/download/v3.5.0/` and every entry signed; the downloaded
  `MuseCodeIcon_3.5.0_x64-setup.exe` hashes to `89ffbfda…be70c42fa`, exactly what `SHA256SUMS` carries;
  the release body opens with "What's new in 3.5.0" and the notes above.
- **README** download links moved to 3.5.0 (desktop and root) and the roadmap
  gained a line; all in the release commit, so the tag carries them.
- **CI fix after the tag:** the new Rust job failed in run `47576879601` because `cargo test` checks
  `tauri.conf.json`'s `externalBin` and `binaries/node-<triple>` is gitignored; `release.yml` gets it
  from `beforeBuildCommand`, the test job did not. It now runs the cached `fetch-node.mjs` first, and
  that exact sequence passes 16/16 locally.

## v3.5.1 — the Rust tests build what they read

- **Ships:** the same window as 3.5.0, rebuilt after the `rust` CI job was repaired.
- **Why a patch release:** 3.5.0 itself shipped green (run `47576882775`, six jobs), but the `Tests`
  workflow then failed on main twice — run `47576879601` and `47579144086`, both at
  `cargo test` with `resource path resources\server.cjs doesn't exist`. `src-tauri/resources` is
  gitignored build output, and only `release.yml` produced it, through `beforeBuildCommand`.
  f135896 fetched the Node sidecar but stopped there.
- **The fix:** the `rust` job now runs `npm ci`, builds daemon/ui/server/web and runs
  `bundle:server` before `cargo test --locked` — the same sequence `release.yml` uses, proven locally
  (16/16). Only the workflow changed; no app source moved.
- **Version:** 3.5.1 in all six `package.json` manifests and `package-lock.json`, `Cargo.toml`, the
  app's `Cargo.lock` line and `tauri.conf.json`; changelog entry added; desktop and root README
  download links moved on, while the roadmap line that records what 3.5.0 shipped stays at `v3.5.0`.
- **Verification before tagging:** the repaired sequence run locally — `bundle:server` then
  `cargo test --locked` 16/16; UI 565/565; web 71/71; server 311 pass with the 11 known Windows
  `EPERM` symlink `file viewer` subtests (they pass on Linux CI); web build clean.

### v3.5.1 shipped

- **Tag `v3.5.1`**, run `47580793769`: guard, desktop-windows, desktop-macos, desktop-linux, notes and
  checksums — all six green. Windows built first; macOS and Linux ran in parallel after it.
- **The `Tests` workflow went green again** (run `47580790590`, 5 m 48 s): the first green run since
  3.4.4, and the first where the Rust job actually executed its 16 tests on GitHub.
- **16 assets**: `MuseCodeIcon_3.5.1_universal.dmg`, `MuseCodeIcon_3.5.1_universal-macos.zip`,
  `MuseCodeIcon_universal.app.tar.gz` (+`.sig`), `MuseCodeIcon_3.5.1_x64-setup.exe` (+`.sig`) and its
  portable zip, AppImage/deb/rpm (+`.sig`s) with the Linux portable zip, plus `latest.json` and `SHA256SUMS`.
- **Checked after publishing:** `latest.json` is version 3.5.1 with all ten platform keys, every URL
  under `/download/v3.5.1/` and every entry signed; the downloaded `MuseCodeIcon_3.5.1_x64-setup.exe`
  hashes to `50f20ca9…76a280c67`, exactly what `SHA256SUMS` carries; the release body opens with
  "What's new in 3.5.1" and the notes above; the release is marked Latest.

## v3.5.2 — every Meta model in the picker

- **Ships:** Ember, SAM, Voice Transcribe and Image in the model list beside Spark and Wonder;
  every chat model shows its 1M-token context window, each row explains what the model is for,
  and contributor tiers keep their data-use warning. Media-only models carry no context number
  because they take none.
- **Version:** 3.5.2 in all six `package.json` manifests and `package-lock.json`, `Cargo.toml`, the
  app's `Cargo.lock` line and `tauri.conf.json`; changelog entry added; desktop and root README
  download links and roadmap moved on; CONTRIBUTING's newest-tag line brought up to date (it was
  still on v3.4.4).

### v3.5.2 shipped

- **Tag `v3.5.2`**, run `47815360061`: guard, desktop-windows, desktop-macos, desktop-linux, notes and
  checksums — all six green first try.
- **16 assets**: `MuseCodeIcon_3.5.2_universal.dmg`, `MuseCodeIcon_3.5.2_universal-macos.zip`,
  `MuseCodeIcon_universal.app.tar.gz` (+`.sig`), `MuseCodeIcon_3.5.2_x64-setup.exe` (+`.sig`) and its
  portable zip, AppImage/deb/rpm (+`.sig`s) with the Linux portable zip, plus `latest.json` and `SHA256SUMS`.
- **Checked after publishing:** `latest.json` reports `version: 3.5.2` with all ten platform keys;
  the downloaded `MuseCodeIcon_3.5.2_x64-setup.exe` hashes to `1f00d89a…0d70cd193`,
  exactly what `SHA256SUMS` carries; the signature is the author's cert (self-signed root,
  as documented); the release body opens with "What's new in 3.5.2" and the notes above.

## Notification chimes and standing brainstorm chip

- **Chimes:** a turn finishing, failing, or a thread asking for the user now plays a short
  Web Audio chime, even with the window focused. `model/chime.ts` picks the sound per event,
  `app/chime.ts` plays it (silent without audio, never throws), and the controller rings it
  through `attachChime` next to the OS notifier. One `notifyAlerts` pref (on by default, toggle
  in Settings → Notifications) gates chimes and popups together.
- **Popup:** a question or approval in any thread but the open one raises a toast with an
  "Open thread" action that jumps straight to it.
- **Suggestions:** the model instruction now demands grounding in the user's last message and
  the reply, naming the thread's files and decisions and preferring unasked-for next steps;
  a standing "Brainstorm follow-ups" chip goes last under every reply (hover previews the
  full prompt, never dims as sent, skipped when the model wrote its own).
- **Skill routing re-verified:** 12 adversarial probes by execution (case, hyphens, ties,
  instruction verbs, stopwords, substrings) all match the name-only design; uncovered edges
  locked in as regression tests.
- **Unreleased.**

## v3.5.3 — chimes, jump popups, standing brainstorm chip

- **Ships:** notification chimes for finished/failed/asking turns, jump-to-thread popups for
  questions outside the open thread, grounded follow-up chips, and the standing brainstorm chip.
- **Version:** 3.5.3 in all six `package.json` manifests and `package-lock.json`, `Cargo.toml`, the
  app's `Cargo.lock` line and `tauri.conf.json`; changelog entry added; desktop and root README
  download links and roadmap moved on.

### v3.5.3 shipped

- **Tag `v3.5.3`**, run `47822746840`: guard, desktop-windows, desktop-macos, desktop-linux, notes and
  checksums — all six green first try.
- **16 assets**: `MuseCodeIcon_3.5.3_universal.dmg`, `MuseCodeIcon_3.5.3_universal-macos.zip`,
  `MuseCodeIcon_universal.app.tar.gz` (+`.sig`), `MuseCodeIcon_3.5.3_x64-setup.exe` (+`.sig`) and its
  portable zip, AppImage/deb/rpm (+`.sig`s) with the Linux portable zip, plus `latest.json` and `SHA256SUMS`.
- **Checked after publishing:** `latest.json` reports `version: 3.5.3` with all ten platform keys;
  the downloaded `MuseCodeIcon_3.5.3_x64-setup.exe` hashes to `c3dd316e…3083eaa4`,
  exactly what `SHA256SUMS` carries; the signature is the author's cert (self-signed root,
  as documented); the release body opens with "What's new in 3.5.3" and the notes above.

## Instant threads and the /figma harness

- **Root cause of the slowness:** every first touch of a project awaited a cold `muse serve`
  spawn (bare `muse --version` alone costs 0.7s here) plus resume and up-to-4 serial 1000-event
  history pages, while the thread view rendered a literally blank div.
- **Fixed:** opening a thread shows a spinner with "Loading conversation…" (announced once);
  boot warms the last project's host in the background so the first send or open lands on a
  live host; `listPending` now flies alongside history paging instead of after it; hosts idle
  over 15 minutes with no running turn are put to sleep (opportunistically per acquisition —
  no timers) and restart on demand. Only the last project warms; pinned projects stay cold.
- **/figma harness:** `/figma <link> [request]` attaches a Figma design, file, prototype or
  board to the turn with its oEmbed title and author (no token needed); metadata failure
  degrades to a bare mention instead of failing the send. Server route validates the host so
  the fetch can only ever ask Figma itself.
- **Cache-course corrections:** the sync route first re-read an already-consumed request body
  (cursor always null — caught by its own test); snapshots re-anchor the tail like full loads
  do, or catch-up has nowhere to page from.
- **Unreleased.**

## v3.5.4 — instant threads and the /figma harness

- **Ships:** disk-cached transcripts that paint instantly and sync behind the render,
  last-project host warmup, idle host sleep, thread loading indicators, and `/figma`.
- **Version:** 3.5.4 in all six `package.json` manifests and `package-lock.json`, `Cargo.toml`, the
  app's `Cargo.lock` line and `tauri.conf.json`; changelog entry added; desktop and root README
  download links and roadmap moved on.

### v3.5.4 shipped

- **Tag `v3.5.4`**, run `47984452000`: guard, desktop-windows, desktop-macos, desktop-linux, notes and
  checksums — all six green first try.
- **16 assets**: `MuseCodeIcon_3.5.4_universal.dmg`, `MuseCodeIcon_3.5.4_universal-macos.zip`,
  `MuseCodeIcon_universal.app.tar.gz` (+`.sig`), `MuseCodeIcon_3.5.4_x64-setup.exe` (+`.sig`) and its
  portable zip, AppImage/deb/rpm (+`.sig`s) with the Linux portable zip, plus `latest.json` and `SHA256SUMS`.
- **Checked after publishing:** `latest.json` reports `version: 3.5.4` with all ten platform keys;
  the downloaded `MuseCodeIcon_3.5.4_x64-setup.exe` hashes to `e6c13128…75203805`,
  exactly what `SHA256SUMS` carries; the signature is the author's cert (self-signed root,
  as documented); the release body opens with "What's new in 3.5.4" and the notes above.

## Muse Ember 1.1 and Muse Spark 1.1 join the picker

- **Shipped models:** `muse-ember-1.1` (launched 7 Dec 2026, free through Dec 15, then $0.07/$0.35 per M, 1M context) and `muse-spark-1.1` (the original Spark, Standard mode only) added to the picker's unlisted-models list in `client.ts`, so the picker matches Meta's model page. Muse Spark Open and Muse Glimmer are open-weight only — they run on your own hardware, not through `muse serve` — so they are not picker entries.
- **Explanations:** every picker row now names what its model is for. Catalog Spark rows (whose `description` is null) fall back to Meta's one-liner; Wonder, Ember, SAM, Voice Transcribe, Image and Wonder Full rows got fuller explanations from Meta's model docs. Prices added for both Ember versions.
- **Version:** 3.5.5 in all six `package.json` manifests and `package-lock.json`, `Cargo.toml`, the app's `Cargo.lock` line and `tauri.conf.json`; changelog entry added; desktop and root README download links and roadmap moved on.
- **Unreleased.**

## v3.5.5 — Muse Ember 1.1 and Muse Spark 1.1 in the picker

- **Ships:** Ember 1.1 and Spark 1.1 in the model picker with explanations on every model row.
- **Version:** 3.5.5 in all six `package.json` manifests and `package-lock.json`, `Cargo.toml`, the app's `Cargo.lock` line and `tauri.conf.json`; changelog entry added; desktop and root README download links and roadmap moved on.

### v3.5.5 shipped

- **Tag `v3.5.5`**, run `48133413611`: guard, desktop-windows, desktop-linux, notes and checksums green. The desktop-macos job was cancelled about 15 minutes in on its first attempt (no failure log — a runner-side cancellation) and went green on a failed-jobs rerun.
- **16 assets**: `MuseCodeIcon_3.5.5_universal.dmg`, `MuseCodeIcon_3.5.5_universal-macos.zip`, `MuseCodeIcon_universal.app.tar.gz` (+`.sig`), `MuseCodeIcon_3.5.5_x64-setup.exe` (+`.sig`) and its portable zip, AppImage/deb/rpm (+`.sig`s) with the Linux portable zip, plus `latest.json` and `SHA256SUMS`.
- **Checked after publishing:** `latest.json` reports `version: 3.5.5` with all ten platform keys, every entry signed; the downloaded `MuseCodeIcon_3.5.5_x64-setup.exe` hashes to `21f0c6cc…a0f6a0ad`, exactly what `SHA256SUMS` carries; the release body opens with "What's new in 3.5.5"; the release is marked Latest.

## Windows symlink fallback in the file viewer tests

- **Root cause:** the `file viewer` suite's `project()` helper made a symlink to a file outside the project to prove the server refuses escapes. Windows without Developer Mode or admin rights cannot create symlinks, so Node throws `EPERM` and all 11 subtests failed on Windows (they passed on Linux CI).
- **Fix (test-only, no app source):** where the symlink is refused with `EPERM`/`EACCES`, the helper falls back to a directory **junction** to the outside folder, and the escape path becomes `escape/secret.txt`. Junctions need no privilege and resolve identically under `realpath`, which is what `resolveInRoot` checks, so the refusal is proven the same way on every platform. The folder-listing assertion no longer assumes the link sorts as a file.
- **Verified:** server suite on Windows now **329 pass, 0 fail, 1 skipped** — the first fully green run on Windows.
- **Version:** 3.5.6 in all six `package.json` manifests and `package-lock.json`, `Cargo.toml`, the app's `Cargo.lock` line and `tauri.conf.json`; changelog entry added; desktop and root README download links and roadmap moved on.
- **Unreleased.**

## v3.5.6 — the server suite passes on Windows

- **Ships:** the junction fallback, so the server tests are green on Windows too.
- **Version:** 3.5.6 in all six `package.json` manifests and `package-lock.json`, `Cargo.toml`, the app's `Cargo.lock` line and `tauri.conf.json`; changelog entry added; desktop and root README download links and roadmap moved on.

### v3.5.6 shipped

- **Tag `v3.5.6`**, run `48141208191`: guard, desktop-windows, desktop-linux, notes and checksums green. The desktop-macos job was cancelled on its first attempt again (same runner-side pattern as 3.5.5) and went green on a failed-jobs rerun. Root cause found afterwards: the "Verify the Intel half" step's `timeout-minutes: 15` — Rosetta install plus lipo checks can exceed it, and a step timeout reads as `cancelled`, not `failure`. Raised to 30 minutes and added a 60-minute job-level timeout for desktop-macos (separate commit, not part of this tag).
- **16 assets**: `MuseCodeIcon_3.5.6_universal.dmg`, `MuseCodeIcon_3.5.6_universal-macos.zip`, `MuseCodeIcon_universal.app.tar.gz` (+`.sig`), `MuseCodeIcon_3.5.6_x64-setup.exe` (+`.sig`) and its portable zip, AppImage/deb/rpm (+`.sig`s) with the Linux portable zip, plus `latest.json` and `SHA256SUMS`.
- **Checked after publishing:** `latest.json` reports `version: 3.5.6` with all ten platform keys, every entry signed; the downloaded `MuseCodeIcon_3.5.6_x64-setup.exe` hashes to `e7b3d612…1c947`, exactly what `SHA256SUMS` carries; the release body opens with "What's new in 3.5.6"; the release is marked Latest.

## Host banner recovers instead of sticking

- **Reported:** after updating, the app showed "Muse needs attention" with EPIPE errors and
  looked totally disconnected. Live probes of the running app found it healthy (5 hosts up,
  spawns/sessions/resumes all working, 4MB resume in 0.2s): the episode was transient, but
  the banner latches on any host failure and only ever cleared on a settings restart — so
  one boot-storm hiccup or dead-folder touch left the app looking broken forever.
- **Fixed:** a spawn that succeeds after any failure emits a `recovered` host event, and the
  UI clears the banner silently on it (no toast, so a flapping host cannot toast-storm).
- **Unreleased.**

## v3.5.7 — the Muse banner clears itself

- **Ships:** the host-recovery signal above.
- **Version:** 3.5.7 in all six `package.json` manifests and `package-lock.json`, `Cargo.toml`, the
  app's `Cargo.lock` line and `tauri.conf.json`; changelog entry added; desktop and root README
  download links and roadmap moved on.

### v3.5.7 shipped

- **Tag `v3.5.7`**, run `48200987062`: guard, desktop-windows, desktop-macos, desktop-linux, notes and
  checksums — all six green first try.
- **16 assets**: `MuseCodeIcon_3.5.7_universal.dmg`, `MuseCodeIcon_3.5.7_universal-macos.zip`,
  `MuseCodeIcon_universal.app.tar.gz` (+`.sig`), `MuseCodeIcon_3.5.7_x64-setup.exe` (+`.sig`) and its
  portable zip, AppImage/deb/rpm (+`.sig`s) with the Linux portable zip, plus `latest.json` and `SHA256SUMS`.
- **Checked after publishing:** `latest.json` reports `version: 3.5.7` with all ten platform keys;
  the downloaded `MuseCodeIcon_3.5.7_x64-setup.exe` hashes to `2c187867…6ae36efd`,
  exactly what `SHA256SUMS` carries; the signature is the author's cert (self-signed root,
  as documented); the release body opens with "What's new in 3.5.7" and the notes above.

## Plan panel reopens itself on plan updates

- **Reported:** a closed plan panel stayed closed when the plan changed; the user had to
  click the restore icon to see the new plan.
- **Fixed:** every `session/todoListChanged` event drops that thread's `plan:` key from the
  hidden cards, so the fresh plan paints on its own. Other event types and other cards
  (goal, background tasks) are untouched, and a merely collapsed panel keeps its state.
- **Unreleased.**

## v3.5.8 — fresh plans reopen their panel

- **Ships:** the plan-panel auto-reveal above.
- **Version:** 3.5.8 in all six `package.json` manifests and `package-lock.json`, `Cargo.toml`, the
  app's `Cargo.lock` line and `tauri.conf.json`; changelog entry added; desktop and root README
  download links and roadmap moved on.

### v3.5.8 shipped

- **Tag `v3.5.8`**, run `48202874252`: guard, desktop-windows, desktop-macos, desktop-linux, notes and
  checksums — all six green first try.
- **16 assets**: `MuseCodeIcon_3.5.8_universal.dmg`, `MuseCodeIcon_3.5.8_universal-macos.zip`,
  `MuseCodeIcon_universal.app.tar.gz` (+`.sig`), `MuseCodeIcon_3.5.8_x64-setup.exe` (+`.sig`) and its
  portable zip, AppImage/deb/rpm (+`.sig`s) with the Linux portable zip, plus `latest.json` and `SHA256SUMS`.
- **Checked after publishing:** `latest.json` reports `version: 3.5.8` with all ten platform keys;
  the downloaded `MuseCodeIcon_3.5.8_x64-setup.exe` hashes to `40576518…398c28900`,
  exactly what `SHA256SUMS` carries; the signature is the author's cert (self-signed root,
  as documented); the release body opens with "What's new in 3.5.8" and the notes above.

## Pending prompts sit under the previous reply

- **Reported:** with the prompt item slow to land, the running turn's Working
  line painted above the user's just-sent message (the lingering echo rendered
  after the whole timeline), and a mismatched echo could double the message.
- **Fixed:** pending prompts interleave into the thread timeline by write time
  (`model/timeline.ts`, pinned ahead of their own turn whatever the clocks say),
  so a fresh message sits under the previous reply and Working lands under it;
  an echo whose turn already shows its prompt stays out (steered notes excepted).
  Covered by `test/timeline.test.ts` (7 tests) plus a scripted demo reproduction.
- **Unreleased.**

## Router traffic runs on the official OpenAI SDK

- **New:** router model probes and adapter chat completions go through the `openai` package (v7)
  instead of hand-rolled fetch: same requests, retries off, streams unbounded, keyless servers
  unchanged, Meta route untouched (it carries no base URL at all). Servers that ignore `stream: true`
  still get a whole-body answer from the same POST; odd `/models` bodies fall back to a tolerant raw read.
- **Unreleased.**

## Thread loads say they are loading

- **Reported:** opening a thread showed a blank view or a stale cached snapshot with no signal, then
  jumped when the fresh state landed; a sent message could sit with no visible progress either.
- **Fixed:** an empty loading thread shows a centered Loading panel with a filling bar; a cached
  snapshot carries a floating Syncing strip (overlay, no layout shift) until the sync lands or fails;
  a non-empty reload shows the same strip as Loading. New `syncing` flag on the thread state, set
  around the cached-sync converge.
- **Unreleased.**

## Provider upgrades from the OpenCode playbook

- **New:** env-held keys (explicit key first, then first set var, read per request); per-provider and
  per-model header/body overlays with validation and secrets kept out; a shipped cost/limits/variants
  catalog with per-model overrides; tool-capability gating that refuses unsupported turns up front;
  named model variants (effort + body) selectable from the picker; picker rows showing price, window
  and tool support; router turns priced like Meta ones. API keys no longer echo to views, and saving
  or toggling a router preserves fields the call did not name (toggling used to wipe the key).
- **Unreleased.**

## Skill upgrades from the OpenCode playbook

- **New:** sends carry a short skill library with added/removed/changed deltas instead of silence;
  folder skills record content hashes with re-approval on change; remote skills ask once before ever
  applying; versioned skill feeds (`index.json` pull into a local cache, traversal/size guarded, atomic
  swap) managed from Settings; SKILL.md frontmatter standard documented with a sample skill.
- **Unreleased.**

## v4.0.0 — routers on the official OpenAI SDK

- **Ships:** the SDK router transport above, pending prompts under the previous reply, the thread
  loading indicator, and the provider + skill upgrades from the OpenCode playbook.
- **Version:** 4.0.0 in all six `package.json` manifests and `package-lock.json`, `Cargo.toml`, the
  app's `Cargo.lock` line and `tauri.conf.json`; changelog entry added; desktop and root README
  download links and roadmap moved on.

### v4.0.0 shipped

- **Tag `v4.0.0`**, run `48480868596`: guard, desktop-windows, desktop-macos, desktop-linux, notes and
  checksums — all six green first try.
- **16 assets**: `MuseCodeIcon_4.0.0_universal.dmg`, `MuseCodeIcon_4.0.0_universal-macos.zip`,
  `MuseCodeIcon_universal.app.tar.gz` (+`.sig`), `MuseCodeIcon_4.0.0_x64-setup.exe` (+`.sig`) and its
  portable zip, AppImage/deb/rpm (+`.sig`s) with the Linux portable zip, plus `latest.json` and `SHA256SUMS`.
- **Checked after publishing:** `latest.json` reports `version: 4.0.0` with all ten platform keys;
  the downloaded `MuseCodeIcon_4.0.0_x64-setup.exe` hashes to `2b9d93e7…564179`,
  exactly what `SHA256SUMS` carries; the signature is the author's cert (self-signed root,
  as documented); the release body opens with "What's new in 4.0.0" and the notes above;
  `/releases/latest` points at `v4.0.0`.

## In-app browser tab + TinyFish web research (unreleased)

- **What:** a globe button beside the file-tree icon opens an in-app browser tab
  per thread (omnibox, back/forward, per-thread history, always-visible "open
  externally"); non-URL input runs TinyFish web research and lists hits with
  open + "ask the agent" actions, which prefill the thread's composer.
- **Why this shape:** opencode's browser stack is Electron + CDP, which has no
  Tauri path, so the visible tab is an iframe with its own history stack
  (SOP-safe). Agent browsing during jobs stays with the already-wired `browse`
  MCP (verified enabled, `muse mcp list`), surfaced as a status line in the
  tab; the tab adds visibility plus the ask-agent handoff.
- **Server:** `packages/server/src/research.ts` speaks TinyFish's MCP endpoint
  (`POST https://agent.tinyfish.ai/mcp`, `tools/call` for `search`, keyless by
  default, `initialize` + `Mcp-Session-Id` when `TINYFISH_API_KEY` is set, 25 s
  timeout, 256 KB cap), behind `POST /api/research/search` (400 blank, 502
  upstream). `ResearchResult` threads through `MuseCodeIconClient`, the web
  client, the demo client and `FakeClient`.
- **UI details:** `BrowserView.tsx`; `FilePanel.browser` keeps files state
  underneath; tree/file clicks leave the browser; `loadMcpServers(quiet)` lets
  the status line fail silently (demo shows "unknown", no toast).
- **Verified:** UI 626/626, web 72/72, server 377 (376 pass, 1 pre-existing
  skip); live keyless probe returned 10 hits with exactly the parsed
  `url/title/snippet` fields; four headless-Edge demo screenshots inspected
  (files header, empty tab, results, a real page in the frame).
- **Not committed:** all of the above is uncommitted post-4.0.0 work, awaiting
  the user's release word.

## Native embedded browser pane (unreleased)

- **What:** the browser tab's page is now a real native webview floating over the
  files panel (Tauri multiwebview, `Window::add_child`), not an iframe — every
  site loads, with address bar, back/forward/reload, per-thread pages, console
  hooks, page snapshots and Windows screenshots. The iframe stays as the
  fallback (demo, plain browsers, any pane failure).
- **Rust (`apps/desktop/src-tauri/src/browser.rs`, the only `unstable` module):**
  11 commands (`browser_show/hide/navigate/back/forward/reload/rect/state/
  snapshot/console/screenshot`), `browser://navigated|loaded|title` events, new-
  window links escape to the system browser, non-http(s) URLs are refused.
  Permissions in `permissions/browser.toml`, granted in `capabilities/main.json`.
- **Frontend:** `NativeBrowserPane` interface + `get/setBrowserPane` holder in
  the UI package, Tauri implementation in `apps/web/src/browserPane.ts`;
  `BrowserView` shows/hides/places the pane, syncs URLs from its events, and
  asks the agent with a snapshot-derived page context attached.
- **Agent side (answers the opencode-parity question):** the agent browses with
  the `browse` MCP (verified live: open, title read, 52 KB screenshot,
  accessibility snapshot, tab close without residue). The embedded pane is the
  human's browser; snapshots bridge pages to the agent through ask-agent.
- **Found while verifying:** `browser_show` first answered a racy `about:blank`
  (now answers the requested URL); screenshots must BitBlt the screen —
  PrintWindow paints WebView2 black — so the window must be on top, as it is in
  every real flow; debug runs need their own `WEBVIEW2_USER_DATA_FOLDER` next
  to a running installed app, and orphaned sidecars lock the target dir.
- **Verified:** Rust 20/20, UI 629/629, web 72/72, server 376 + 1 pre-existing
  skip; 18/18 live-app command checks over CDP; screenshot pixels inspected
  (real page); 11/11 view-wiring checks with an injected fake pane; research
  route live (10 real TinyFish hits). Window state backed up and restored; the
  user's running app was never touched. Uncommitted, awaiting release word.
- **Docs:** `docs/BROWSER.md` covers the subsystem (research API, pane commands
  and events, agent story, contributor notes); README gains the feature bullet,
  roadmap line, TinyFish disclosure and docs inventory; CONTRIBUTING's suite
  counts and desktop pin rule are current.

### v4.1.0 shipped

- **Commit `6a8d077`** ("Release 4.1.0: native browser pane and TinyFish web
  research", 39 files), **tag `v4.1.0`**, run `48575773119`: guard,
  desktop-windows, desktop-macos, desktop-linux, checksums and notes — all six
  green first try; the main-branch Tests run green too.
- **16 assets**: `MuseCodeIcon_4.1.0_universal.dmg`,
  `MuseCodeIcon_4.1.0_universal-macos.zip`,
  `MuseCodeIcon_universal.app.tar.gz` (+`.sig`),
  `MuseCodeIcon_4.1.0_x64-setup.exe` (+`.sig`) and its portable zip,
  AppImage/deb/rpm (+`.sig`s) with the Linux portable zip, plus `latest.json`
  and `SHA256SUMS`.
- **Checked after publishing:** `latest.json` reports `version: 4.1.0` with all
  ten platform keys; the downloaded `MuseCodeIcon_4.1.0_x64-setup.exe` hashes
  to `9F8F7BDC…04AEF`, exactly what `SHA256SUMS` carries; the signature is the
  author's cert (`CN=yourbossdonpely`, self-signed root, as documented); the
  release body opens with "What's new in 4.1.0" and the exact changelog entry;
  `/releases/latest` points at `v4.1.0`.
- **Version spots:** the six `package.json` manifests, `package-lock.json` (7
  workspace entries; 4 third-party `4.0.0`s left alone), `Cargo.toml`, the
  `musecodeicon` line of `Cargo.lock`, `tauri.conf.json`, the `research.ts`
  user agent, `CONTRIBUTING.md`'s newest tag, the changelog entry, and the
  README download links, roadmap and feature bullet.

## GitHub hygiene pass — issues reconciled, bridge frozen (11 Dec 2026)

- **Audit:** local `main` equals `origin/main`, latest tag `v4.1.0` published with
  16 assets; the repo already carried 12 open issues under the `v4.2.0 hardening +
  browser completion` milestone. Each was rechecked against the shipped code.
- **Closed as already shipped in 3.5.0 (#5):** the composer `/` menu searches the
  whole-folder skill index (`useRemoteSkillMatches` in `Composer.tsx`,
  `/api/skills/matches`, controller `lookupSlashSkill`), debounced with a
  stale-response guard — the issue's premise predated that change.
- **Verified still open:** window-restore two-display check (#1), stale frontend
  asset pruning (#2, no prune code exists), loopback Host pinning (#3, Host header
  only builds share URLs), attachment-URL revoke on submit + lightbox scroll lock
  (#4), sanitized diagnostics bundle (#6 — `POST /api/diagnostics` is code
  diagnostics, not a bundle), console drawer + TinyFish key status (#7,
  `browser_console` has no UI consumer), catalog drift guard (#8, `UNLISTED_MODELS`
  still hardcoded in `client.ts`), mobile relay (#10), signing/notarization (#11,
  blocked on certificate purchase).
- **Decided and recorded (#9):** the bridge GUI is in maintenance mode — frozen,
  fixes only, kept for the OpenCode/FreeBuff proxy; new GUI work lands in
  MuseCodeIcon. Root README, bridge README and this log now say the same thing.
- **Fixed stale docs:** the root README download table still pointed at v4.0.0;
  moved to v4.1.0. Link audit: discussions, issues/new, security advisories and
  the v0.23.7 tag all resolve (200).
- **Repo settings:** About (GPL-3.0), topics (20) and Discussions (6 categories)
  verified current; the empty Wiki is disabled so the repo's one front door is
  the README/docs in git. Issue templates and `SECURITY.md` added.
- **Hygiene:** `.local/` (browse relay token) gitignored — runtime state is
  never committed.

## v4.2.4 — terminal in the top bar, sidebar keeps its name

- **Terminal moved:** the terminal is now a panel view opened from its button
  in the files panel header, right after the browser (globe) button, instead
  of a card in the dock above the composer. Tree/browser/terminal/file tabs
  switch mutually exclusively; the freed dock space lets the files-changed
  bar sit directly over the composer. Verified in the demo build
  (screenshot inspected: terminal fills the panel, input ready).
- **Layers icon answered:** the composer's stack/layers button is "Queue as
  batch" — it sends each `---`-separated draft section as its own prompt, and
  works. It only looked dead because it silently disabled itself until the
  draft had separators; it now stays clickable and toasts what is missing.
- **Sidebar floor:** minimum width raised 220 → 264px (clamp and stored-pref
  validation), measured to fit "MuseCodeIcon by Don PELY" in full at the
  header's 14px semibold. Old narrower preferences fall back to the default.
- **Version:** 4.2.4 in all six manifests and `package-lock.json`,
  `Cargo.toml`/`Cargo.lock`, `tauri.conf.json`; changelog entry; README
  links and roadmap moved on.

### v4.2.4 shipped

- **Tag `v4.2.4`**, run `48919662775`: guard, desktop-windows, desktop-linux,
  desktop-macos, notes and checksums — all six green first try; 4.2.3's run
  finished green beside it.
- **16 assets**; `latest.json` reports `version: 4.2.4` with all ten platform
  keys under `/download/v4.2.4/`, every entry signed; the downloaded
  `MuseCodeIcon_4.2.4_x64-setup.exe` hashes to `717b4336…416f8e20d`, exactly
  what `SHA256SUMS` carries.
- **Suites before tagging:** server 389 pass + 1 skip, UI 644/644, web 76/76,
  daemon 66/66, Rust 20/20. Terminal-in-panel and the provider cards were
  screenshot-verified in the demo build; the tree-toggle and panel
  mutual-exclusion are unit-tested.

## v4.2.3 — tree button leaves the browser, provider cards

- **Reported:** clicking the file-tree icon while the web tab is open did not
  reliably switch back to the file manager; users had to click the globe.
- **Cause:** the tree button passed `!showTree` computed from the pre-browser
  panel state, so with the tree already on behind the browser it toggled to
  the open file instead. It now always shows the tree while browsing (pure
  helper + regression tests), and its label/active state read correctly
  while the browser is up.
- **Settings polish:** Router providers redesigned as cards — Meta default
  card, per-router cards with status pill (Active/Ready/Configured/Needs
  attention/Disabled/Not tested from the same picker gates), endpoint,
  model count, key state, last probe, and a Models refresh action; the
  add/edit form is a dashed card with labeled fields and advanced JSON
  collapsed behind a toggle. Verified visually in the demo build
  (screenshot inspected) plus the full suites.
- **Version:** 4.2.3 in all six manifests and `package-lock.json`,
  `Cargo.toml`/`Cargo.lock`, `tauri.conf.json`; changelog entry; README
  links and roadmap moved on.

### v4.2.3 shipped

- **Tag `v4.2.3`**, run `48917329938`: guard, desktop-windows, desktop-linux,
  desktop-macos, notes and checksums — all six green first try.
- **16 assets**; `latest.json` reports `version: 4.2.3` with all ten platform
  keys under `/download/v4.2.3/`, every entry signed; the downloaded
  `MuseCodeIcon_4.2.3_x64-setup.exe` hashes to `7ba2ce7e…74800b317`, exactly
  what `SHA256SUMS` carries.

## v4.2.2 — snapshots stay current while you work

- **Reported:** closing and reopening the app, then opening the thread just
  worked on, still took forever — not a new-project problem.
- **Cause:** transcript snapshots were written only at load time. On the real
  database 9 of 12 snapshots were stale (Muse's log had moved minutes to
  days past `saved_at`), so reopening painted a stale snapshot, then sync
  found the log moved, spawned the host (~100 s on slow projects), mismatched
  heads, and took a full reset reload.
- **Fix:** streamed view events append to the session's snapshot as they
  arrive (the server's `track()` chokepoint), flushing on turn completion,
  at 200 buffered events, or after a 3 s debounce, and on server close.
  Pending approvals/inputs are tracked into the snapshot alongside. A
  snapshot therefore matches the log it was flushed from, and the quiet-sync
  path from 4.2.1 engages on reopen. Snapshot-test covered: streamed
  approval + turn completion land in the snapshot with head advanced.
- **Version:** 4.2.2 in all six manifests and `package-lock.json`,
  `Cargo.toml`/`Cargo.lock`, `tauri.conf.json`; changelog entry; README
  links and roadmap moved on.

### v4.2.2 shipped

- **Tag `v4.2.2`**, run `48789700798`: guard, desktop-windows, desktop-linux,
  desktop-macos, notes and checksums — all six green first try; the
  main-branch Tests run green too.
- **16 assets**; `latest.json` reports `version: 4.2.2` with all ten
  platform keys under `/download/v4.2.2/`, every entry signed; the
  downloaded `MuseCodeIcon_4.2.2_x64-setup.exe` hashes to
  `1aefabc1…8461dadb8`, exactly what `SHA256SUMS` carries; the release body
  opens with "What's new in 4.2.2".
- **Suites before tagging:** server 389 pass + 1 skip (no force-exit), UI
  642/642, web 76/76, daemon 66/66, Rust 20/20.

## v4.2.1 — instant thread opens

- **Measured first** (copied DB + built server, real threads): cached resume
  paint 170–409 ms for a 4 MB / 4,000-event snapshot (fold itself is 5 ms,
  JSON parse ~26 ms — data-side costs are not the problem). The sync behind
  the paint spawned the project's `muse serve` host and took **99–105 s** on
  the same thread, often ending in a full reset reload. Snapshot cache held
  20 entries/64 MB against ~4 MB snapshots, so working sets churned to cold.
- **Pending in snapshots:** transcript snapshots now store the pending
  approvals/userInputs and active turn (`pending_json`), so cached paints
  restore them instead of dropping them until sync.
- **Quiet sync:** when no host holds the session in this server run and
  Muse's own `session.jsonl` has not moved since the snapshot (mtime check
  over the date tree, hidden internal stores skipped), sync answers from the
  snapshot without spawning anything. Same real thread, same data after the
  fix: sync **33 ms** (was 105,135 ms). A moved log falls through to the
  existing host path unchanged; WSL runtime never defers.
- **Warming:** a fresh load quietly snapshots its project's six newest
  uncached threads while that host is already warm (one project at a time,
  best-effort, closed-store safe). Retention widened to 128 snapshots /
  256 MB (Settings shows the caps).
- **Rendering:** first paint shows the newest 40 timeline entries; earlier
  messages chunk in with scroll preservation, and the turn rail expands the
  window to jump. Fold/search/rail data stay whole-thread.
- **Timing logs:** fresh loads over 1 s log host/wait breakdown to stderr.
- **Version:** 4.2.1 in all six manifests and `package-lock.json`,
  `Cargo.toml`/`Cargo.lock`, `tauri.conf.json`; changelog entry; README
  links and roadmap moved on. Suites before tagging: server 388+1 skip
  (no force-exit needed), UI 642, web 76, daemon 66, Rust 20.

### v4.2.1 shipped

- **Tag `v4.2.1`**, run `48700469076`: guard, desktop-windows, desktop-linux,
  desktop-macos, notes and checksums — all six green first try; the
  main-branch Tests run green too.
- **16 assets** in the usual shape; `latest.json` reports `version: 4.2.1`
  with all ten platform keys under `/download/v4.2.1/`, every entry signed;
  the downloaded `MuseCodeIcon_4.2.1_x64-setup.exe` hashes to
  `cabeb553…571c19`, exactly what `SHA256SUMS` carries; the release body
  opens with "What's new in 4.2.1".

## v4.2.0 — hardening sweep, per-session skills, browser tabs

- **Ships:** the issues sweep below — server hardening, diagnostics bundle,
  model drift guard, frontend pruning, browser console/tabs/downloads,
  per-session skill allowlists, feed update checks, thread-cache controls,
  accessibility guard, phone-steering guidance, and the signing runbook with
  secret-gated macOS notarization hooks.
- **Version:** 4.2.0 in all six `package.json` manifests and `package-lock.json`
  (root + 5 workspace entries), `Cargo.toml`, the `musecodeicon` line of
  `Cargo.lock`, `tauri.conf.json`, the research client version strings, and
  `CONTRIBUTING.md`'s newest tag; changelog entry added; desktop and root
  README download links, feature list and roadmap moved on.

### v4.2.0 shipped

- **Tag `v4.2.0`**, run `48692520277`: guard, desktop-windows, desktop-linux,
  desktop-macos, notes and checksums — all six green first try; the
  main-branch Tests run (`48692514743`, unit + rust) green too.
- **16 assets**: `MuseCodeIcon_4.2.0_universal.dmg`,
  `MuseCodeIcon_4.2.0_universal-macos.zip`,
  `MuseCodeIcon_universal.app.tar.gz` (+`.sig`), `MuseCodeIcon_4.2.0_x64-setup.exe`
  (+`.sig`) and its portable zip, AppImage/deb/rpm (+`.sig`s) with the Linux
  portable zip, plus `latest.json` and `SHA256SUMS`.
- **Checked after publishing:** `latest.json` reports `version: 4.2.0` with all
  ten platform keys, every URL under `/download/v4.2.0/` and every entry
  signed; the downloaded `MuseCodeIcon_4.2.0_x64-setup.exe` hashes to
  `a509e8a4…308ca7`, exactly what `SHA256SUMS` carries; the release body opens
  with "What's new in 4.2.0" and the exact changelog entry.
- **Local suites before tagging:** server 387 pass + 1 skip, UI 640/640,
  web 76/76, daemon 66/66, Rust 20/20.

## Issues sweep behind v4.2.0 (11 Dec 2026)

Worked the open queue one by one, in dependency order. Each item landed as its
own commit with tests before the next began.

- **#3 Server hardening:** `Host` pinning in the request path (loopback names,
  the configured bind host, allow-listed origins' hosts; wildcard+token is the
  remote-daemon mode), fail-closed refusal to bind non-loopback without a
  token, and a tolerant `close()` for never-started servers. Route tests for
  foreign Host (403), tokenless LAN bind (refused), token bind (starts).
- **#4 UI lifecycle:** echo previews are now `data:` URLs, so tray blob URLs
  are revoked when the tray clears on send (failed sends hand files back with
  fresh previews); the lightbox scroll-locks the page while open.
- **#6 Diagnostics bundle:** `GET /api/diagnostics/bundle` — counts, booleans,
  versions and enum states only, no paths/names/keys/content by construction;
  Settings → Environment copies it or downloads the JSON. Route test proves
  the configured token never appears in it.
- **#8 Catalog drift:** picker descriptions now fall back by Meta family
  pattern, so a newly listed version is described/priced/windowed on day one;
  `test/modelDrift.test.ts` guards every unlisted model plus hypothetical
  next versions. Linking behavior for listed models unchanged.
- **#2 Stale frontend assets:** `frontendAssets.ts` prunes unreferenced hashed
  bundles under the shipped `assets/` at server startup (closure from
  `index.html`; lazy chunks kept; non-shipped folders untouched; failures
  non-fatal). Covers both NSIS upgrade and in-app updater paths.
- **#7 Browser completion:** console drawer in the browser tab (refresh/clear
  via new `browser_console_clear`), honest unavailable text in the iframe
  fallback, TinyFish keyed/keyless boolean in env + diagnostics bundle +
  Settings → Environment.
- **Per-session skill allowlist (new):** the OpenCode-style selection logic —
  each session can allow only chosen skills (`sessions.skill_selection`,
  `NULL` = all). Store + `/api/skills/session` routes + controller filtering
  (auto-match, library block with delta reset, composer slash menu) + tick
  toggles in the skills strip with "Use all skills" reset. Explicitly typed
  `/skill` names are never filtered. Documented in `docs/SKILLS.md`.
- **#13 Browser tabs/downloads:** multi-tab per thread over the one shared
  native pane (switch/close/new; lone blank tab reused), new-window links
  open tabs (`browser://new-window`) instead of escaping externally, downloads
  report via `browser://download` with a list and reveal-in-file-manager by
  id (UI never sends a path). Remaining: site permission prompts — no
  Tauri 2.11.5/wry handler exists; tracked openly on #13.
- **#16 Thread cache:** transcript snapshots now trim by count (20) and bytes
  (64 MB, newest always survives); footprint route + clear route; Settings →
  Environment shows entries/bytes/caps with a Clear button.
- **#17 Feed update checks:** `checkFeedUpdate` compares live indexes with
  the last pull (index only, applies nothing); `GET /api/skills/feeds/updates`
  aggregates per-feed without failing all; Settings feed rows badge
  "Update" with the changed names. Pull/approval rules unchanged.
- **#15 Accessibility:** reduced-motion now covers pop/modal/fade/toast/sheet/
  enter/load animations; `apps/web/test/themeContrast.test.ts` enforces the
  theme header's measured AA numbers automatically. The live region announcer
  and focus keeper already shipped; a live screen-reader session is still
  maintainer work, tracked on #15.
- **#10 Mobile relay:** `GET /api/remote-access` (addresses + instructions,
  never the token) and a Settings → Remote access section; approvals reach an
  open phone page over the existing SSE/cookie flow, browser notifications
  need HTTPS (documented in the instructions). The <768px floating-sidebar
  layout already shipped.
- **#11 Signing (code-side):** `docs/SIGNING.md` runbook and secret-gated
  macOS hooks in `release.yml` (absent secrets = today's ad-hoc flow
  untouched; present = keychain import, conf patch to Developer ID +
  hardened runtime, Tauri notarization). Purchase still blocks #11.
- **#1 Window restore VERIFIED on the packaged build (11 Dec 2026):** built
  the release exe from this tree, drove it on this two-display machine
  (DISPLAY1 2560×1440 @150%, DISPLAY2 1920×1080): restored the saved
  maximized DISPLAY1 state, moved windowed then maximized onto DISPLAY2,
  closed gracefully — saved state read `monitor: DISPLAY2, maximized: true`
  — relaunched and confirmed the window restored maximized filling DISPLAY2
  (rect + screenshot inspected). The original `window-state.json` was backed
  up before and restored byte-for-byte after; no orphaned sidecars left.
- **#14 Packaged macOS/Linux smoke:** protocol written to
  `docs/PACKAGED-SMOKE.md`. Still blocked on hardware: this machine is
  Windows, CI covers headless launch only, and no macOS/real-Linux desktop
  session was available. Issue stays open with the checklist attached.

## Unofficial notice

MuseCodeIcon is an unofficial community project. Not made, endorsed, or
supported by Meta; not affiliated with Meta. "Muse" and "Muse Code" are
trademarks of Meta, used here only to describe what this client connects to.
