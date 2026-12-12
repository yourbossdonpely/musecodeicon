<div align="center">

<img src="docs/assets/app-icon.png" alt="MuseCodeIcon app icon" width="112" />

# MuseCodeIcon by Don PELY

**MuseCodeIcon by Don PELY** — free, GPL-3.0-licensed desktop app (Windows, macOS, Linux) for Meta's Muse Code CLI.
**Gold on black, on every platform.**

> **Unofficial community project — not made, endorsed, or supported by Meta. Not affiliated with Meta.**

</div>

![MuseCodeIcon: start a thread in a project, black theme with gold accents](docs/assets/app-home.png)

**Download:** [MuseCodeIcon v4.2.4](https://github.com/yourbossdonpely/musecodeicon/releases/tag/v4.2.4) — `MuseCodeIcon_4.2.4_x64-setup.exe` for Windows, `MuseCodeIcon_4.2.4_amd64.AppImage` plus `.deb` and `.rpm` for Linux, and `MuseCodeIcon_4.2.4_universal.dmg` for macOS (Apple Silicon and Intel). The app updates itself in-app (Settings → Updates) — on macOS and Linux since 0.23.8, on Windows since 3.2.1, so Windows installs on 3.2.0 or earlier need one manual install first. The Windows installer is self-signed with the author's certificate (untrusted root, so SmartScreen still warns on first run: More info → Run anyway); macOS is ad-hoc signed, not notarized, so read the platform notes below before the first launch. Building from source still works too (see [From source](#from-source)).

You need the `muse` CLI installed and signed in (`muse login`) on a Muse Code plan or pay-as-you-go billing. 

[![License: GPL-3.0](https://img.shields.io/badge/License-GPL--3.0-blue.svg)](LICENSE)
[![Tauri](https://img.shields.io/badge/desktop-Tauri%202-FFC131.svg)](https://tauri.app)
[![Web](https://img.shields.io/badge/web-shared%20React%20UI-61DAFB.svg)](#architecture)
[![Muse Code](https://img.shields.io/badge/powered_by-Muse%20Code%20CLI%20(MSP)-0668E1.svg)](https://developer.meta.com/ai/products/muse-code)
[![Contributors](https://img.shields.io/github/contributors/yourbossdonpely/musecodeicon.svg)](https://github.com/yourbossdonpely/musecodeicon/graphs/contributors)

> 🏆 **Why MuseCodeIcon.** More features than any other Muse GUI — including [Helicon](https://github.com/HarjjotSinghh/helicon), which hasn't shipped since v0.23.6: **30+ exclusive features** no other Muse GUI has together. **Scheduled prompts** that run themselves · **skill folders + automatic loading** that reads your prompt and loads the matching skill for you · **MCP server manager** · **one-click review pass** · **terminal card** · **message edit + rollback** · **task modes** (build/supervised/plan/research/debug) · **follow-up chips** · **read aloud** · **share links** · **syntax diagnostics** · **bare-path auto-attach** · **prompt history + templates** · **turn timeline** · **checkpoints + undo** · **queued message edit + send-now** · **file tree icon colors** · **session handoff** · **worktree manager** · **@-symbol mentions** · **usage forecasting** · **apply review findings** · **bulk thread ops** · **in-app browser + web research**. Full list in [Idea](#idea).

> **MuseCodeIcon** - home of the Muses. An open-source desktop + web ADE for Meta's **Muse Code CLI** (`muse`), in the spirit of the Claude Code desktop app and the Codex / ChatGPT desktop app.

> If it helps you, [star the repo](https://github.com/yourbossdonpely/musecodeicon) — it helps others find it.

**Sidebar-first:** all projects grouped by working directory, each with its tasks and sessions - resume anything, including sessions started from the `muse` terminal TUI.

![A thread with its files open: the work log, every edited file as a chip, the file viewer, skills, and the model, speed and cost for the reply](docs/assets/app-thread.png)

<details>
<summary>Usage and settings</summary>

![Usage: what these threads would have cost at API rates, by day, by model and by thread](docs/assets/app-usage.png)

![Settings: theme (dark by default), code colours, what a new thread starts on, approvals](docs/assets/app-settings.png)

</details>

> **Colours:** gold on black. The app opens in the dark theme on every platform — the window itself is created dark, the splash page is dark, and the first paint is dark — so a light desktop never shows it light. Light and system are still two clicks away in Settings → Appearance.


> ⚠️ **Unofficial community project.** Not made, endorsed, or supported by Meta. MuseCodeIcon is a client for the **Muse Code CLI**, and is unrelated to the Muse assistant app for Mac. "Muse" and "Muse Code" are trademarks of Meta, used here only to describe what this client connects to. This is **not legal advice** - see [Legal](#legal).

---

## Idea

Muse Code today is terminal-only (`muse`, on macOS, Linux and Windows). MuseCodeIcon wraps it in a Codex/Claude-style experience:

- **Projects** grouped by directory the agent worked in (incl. isolated worktrees)
- **Sessions/tasks** per project with full history, resume, and diffs
- **Approvals** surfaced honestly (`onRequest / promptUnmatched / denyUnmatched`), never bypassed
- **One codebase** for desktop (Tauri) and web (same React UI against a remote daemon)
- **Windows that actually works** - runs Muse Code for Windows natively (no WSL), or Muse inside WSL2 with path translation if that is what you use
- **A file viewer beside the thread** - browse the project, read highlighted source, preview and edit Markdown, and view images, video and PDFs; paths Muse Code mentions open there
- **Your real plan meter** - the 5-hour window and weekly cap as Muse Code reports them, in the sidebar and on the usage page
- **Goals you can steer** - set, pause, resume, change and clear a `/goal` from the goal panel or the composer
- **Background work under control** - send a running tool call to the background, stop one, or stop them all; cancel a workflow run, or skip and retry its agents
- **Reasoning effort that sticks** - applied as the session's own default, which is the level `muse serve` actually uses
- **Follow-up chips** - every finished reply ends with clickable next steps that send as-is, each with an edit button; fallbacks tune to the thread's task mode
- **@file mentions** - type `@` in the composer to attach project files; contents ride along with the prompt
- **Share links** - copy a localhost-only replay link for any thread from its menu
- **Read aloud** - speaker button under finished replies, voice + speed in Settings
- **Check syntax** - the files-changed card runs node/JSON/Python/tsc/PowerShell checks on the thread's edits
- **Task modes** - Build, Supervised, Plan, Research or Debug framing per thread, picked in the composer
- **Delete threads** - confirmed, tombstoned so refresh never resurrects them; refused mid-turn
- **Right-click menus** - sidebar threads and projects open the same actions as their three-dots menus
- **Skill folders** - keep any folder of `SKILL.md` skills; `~/.agents/skills` is always scanned; managed from the thread header, Settings, or the file panel's skills strip
- **Automatic skill loading** - loads a folder skill only when your prompt names it, as a whole name (`docker compose`, not just "docker"); a name claimed by several skills loads none (toggleable)
- **One-click Muse install** - first-run setup installs the CLI via Meta's official installer, no terminal detour
- **Edit and rollback** - sent messages offer Copy, Edit-and-resend, and Rollback (reopens history through that turn in a new thread)
- **Command palette actions** - settings/usage pages plus stop, compact, read aloud, share, syntax check, fork, archive, delete for the open thread
- **Turn timeline rail** - a minimap of the thread's turns; click a segment to jump to it
- **Prompt templates** - keep named starters in the composer toolbar; the input auto-grows
- **Starter prompts** - empty threads and fresh projects suggest first prompts that fill the composer
- **Compact density** - squeezes thread and sidebar rows; Settings Appearance or the palette
- **Cancellable progress** - long operations show a spinner toast with Cancel past 300ms
- **Prompt history** - Up/Down in an empty composer recalls sent prompts, terminal-style; the history button searches them all
- **MCP servers** - add and remove user-scope servers in Settings; new threads pick them up
- **One-click review** - the files-changed card sends the diff for a review pass
- **Terminal card** - run shell commands from the thread dock; output stays with the thread
- **Scheduled prompts** - daily-clock prompts that run themselves in their threads while the app is open
- **Auto-attached context** - bare `dir/file.ext` paths named in a prompt attach like `@` mentions
- **Queue control** - revise queued messages, force one through, or drag them into a new order
- **Full-spectrum file tree** - every file type and folder gets its own color; the rest hash stable names to hues
- **Session handoff** - export any thread to a file, import it on another machine as a new session
- **Worktree manager** - list, add, remove and prune git worktrees from the project menu
- **@-symbol mentions** - `@file#name` pins one definition instead of attaching the whole file
- **Usage forecasting** - every meter projects the cap or the landing percentage
- **Apply review findings** - review replies grow a button that sends the model to fix them
- **Bulk thread ops** - tick rows to archive, pin and delete threads together
- **In-app Windows updates** - signed builds with updater entries, so Windows finally self-updates
- **Voice dictation** - mic button transcribes speech into the composer, with live interim text
- **Prompt snippets** - `${1:label}` tab stops, `$1` mirrors and date/time/cwd built-ins in templates
- **Draft polish** - tighten, expand or fix the tone with one cheap model call, Undo included
- **Live token estimate** - what the draft roughly costs, before you send it
- **Quote-to-ask** - select transcript text and question it with one click
- **Smart paste** - code auto-fences with language detection, URLs over selected text become links, lone links paste exactly as copied
- **Batch composer** - split a draft on `---` lines and fire each part into the queue in order
- **Persistent drafts** - text and attachments survive restarts
- **Scheduled send** - hold a prompt for later with countdown and cancel
- **Thread warmup** - the newest threads preload after boot, so opening one is instant
- **File tree menu** - right-click files and folders: open, copy paths, @mention, reveal in Explorer
- **Multicolor transcript** - every tool icon, list number, footer stat, header and plan mark in its own hue
- **Send pinning** - switching threads mid-send never retargets the message
- **Shine sweep** - a gold sheen glides across the open thread's row every few seconds
- **Top-row tools** - templates, polish, schedule, history and batch live above the input; the bottom row breathes
- **Thoughts stay open** - reasoning blocks arrive expanded and stay on screen after the turn ends, so reading them never needs a click
- **Router providers** - add LM Studio, OpenRouter or any OpenAI-compatible endpoint in Settings; a loopback adapter translates between Muse's provider protocol and Chat Completions, and the model picker grows one column per router only while that router is configured, enabled and passing its health check
- **Every skill, searchable** - `/skill` searches and invokes the whole library on this machine, not the first thousand folders, and the index behind it refreshes without rescanning
- **Skills per session** - tick which skills a thread may use in the skills strip; auto-matching, the library sent with each prompt and the `/` menu then offer only those (typing `/skill` by name always works)
- **Auto-follow** - a long-running turn glides back to the latest after two idle minutes up-thread
- **In-app browser + web research** - a globe button beside the file tree opens a real browser tab per thread; questions search the web (TinyFish, keyless) and every page can be handed to the agent with its content attached (see [docs/BROWSER.md](docs/BROWSER.md))

## Architecture

```
packages/ui      shared React UI (desktop + web, single source of truth)
packages/daemon  Node service: spawns `muse serve` per workspace, speaks MSP (JSON-RPC/stdio)
apps/desktop     Tauri 2 shell (Win/Mac/Linux) wrapping packages/ui
apps/web         same UI against a remote daemon
```

- Protocol: **Muse Session Protocol (MSP)** via the official [`@muse-code/sdk`](https://github.com/meta-models/muse-code-sdk) (MIT) + `muse schema generate-ts` types. No TUI scraping.
- Auth: user's own `muse login` (`~/.config/muse/auth.json`). MuseCodeIcon never stores credentials.
- State: local SQLite - `projects (cwd/worktree) → sessions → turns`.

## Roadmap

- [x] Name locked: **MuseCodeIcon** · stack locked: **Tauri + shared React UI**
- [x] PRD + UX spec (sidebar, session view, diffs, approvals) — upstream docs not included in this copy
- [x] `packages/daemon` - MSP connect, list/resume sessions, send/steer, approvals
- [x] `packages/ui` - projects sidebar, session chat, inline diffs, slash commands and skills, goals
- [x] `apps/desktop` - Tauri shell + WSL2 routing + path translation + in-app updater (own `latest.json` feed and signing key)
- [x] `apps/web` - the same UI in a browser against the local server
- [x] `apps/web` - remote daemon mode
- [x] Windows end to end (native Muse Code for Windows, or WSL2 Ubuntu)
- [x] GitHub Releases with a Windows installer (`v0.23.7`; unsigned, so SmartScreen warns)
- [x] macOS releases (universal binary for Apple Silicon and Intel; `v0.23.7`, ad-hoc signed, not notarized)
- [x] Linux builds and releases (`v0.23.7`: AppImage, `.deb`, `.rpm`)
- [x] In-app updates (`v0.23.8`: launch + six-hour checks, sidebar dot, Settings → Updates, install on close)
- [x] Update-check feedback + changelog link (`v0.23.9`)
- [x] Bridge feature ports (`v0.23.10`: chips, mentions, share links, read-aloud, diagnostics, task modes)
- [x] Delete thread, right-click menus, author spelling (`v0.23.11`)
- [x] Skill folders + agents auto-scan + prompt routing (`v0.30.0`)
- [x] Guided Muse install + message Edit/Rollback (`v1.1.0`)
- [x] UI polish: palette actions, timeline rail, templates, starters, density, progress (`v1.2.0`)
- [x] Proven macOS Intel coverage in CI (`v1.2.1`)
- [x] Prompt history, MCP servers, review pass, terminal card, schedules, auto-attached context (`v3.0.0`)
- [x] Canonical updater URL, repo renamed, bridge filed away, composer send pinned right (`v3.0.1`)
- [x] Queued message edit + send-now, file tree icon colors (`v3.1.0`)
- [x] Session handoff, worktrees, symbol mentions, forecasting, review fixes, bulk ops (`v3.2.0`)
- [x] In-app Windows updates, turn rail position, chip prefill (`v3.2.1`)
- [x] Bright current-thread row, release health-check fix (`v3.2.2`)
- [x] Queue reorder, full-spectrum icons, split chips, status colors (`v3.2.3`)
- [x] Ten composer speedups, file menu, multicolor chrome, skills strip, lasting fixes (`v3.3.0`)
- [x] Send pinning, shine sweep, top-row tools, open skills (`v3.3.1`)
- [x] Idle auto-follow (`v3.3.2`)
- [x] Thoughts stay open, GPL-3.0 licence, tests in CI (`v3.3.3`)
- [x] A colour per name, window size and display remembered, honest skills count (`v3.4.0`)
- [x] Skills search over the whole index, paged picker, window restore on scaled displays (`v3.4.1`)
- [x] Skills badge counts every folder scanned (`v3.4.2`)
- [x] Queued sends, name-only skill routing, verbatim pastes, midpoint drops (`v3.4.3`)
- [x] Connect address check, thirty sweep repairs (`v3.4.4`)
- [x] Router providers (LM Studio, OpenRouter, OpenAI-compatible), every skill in the library, index refresh without rescanning (`v3.5.0`)
- [x] Every Meta model in the picker, with context windows and contributor warnings (`v3.5.2`)
- [x] Notification chimes, jump popups, standing brainstorm chip (`v3.5.3`)
- [x] Instant thread opens, idle host sleep, /figma harness (`v3.5.4`)
- [x] Muse Ember 1.1 and Muse Spark 1.1 in the picker, explanations on every model row (`v3.5.5`)
- [x] Server suite passes on Windows: junction fallback for the symlink escape check (`v3.5.6`)
- [x] "Muse needs attention" banner clears itself on recovery (`v3.5.7`)
- [x] Fresh plans reopen their panel on their own (`v3.5.8`)
- [x] Official OpenAI SDK for routers, pending prompts in place, thread loading indicator, provider + skill upgrades from the OpenCode playbook (`v4.0.0`)
- [x] Native browser pane + TinyFish web research (`v4.1.0`)
- [x] Hardening sweep, per-session skills, browser tabs/downloads, diagnostics bundle, feed update checks, phone-steering guidance (`v4.2.0`)
- [x] Instant thread opens: snapshot pending state, host-free quiet sync, cache warming, newest-turns-first rendering (`v4.2.1`)
- [x] Snapshots stay current while you work (streamed events append on turn completion), so reopening after a restart is the quiet path (`v4.2.2`)
- [x] Tree button always leaves the browser, provider cards in Settings (`v4.2.3`)
- [x] Terminal in the panel top bar, sidebar keeps its full name at minimum width, batch button explains itself (`v4.2.4`)
- [ ] Post-v1: mobile relay to steer running sessions from a phone

Open work is tracked on GitHub: the [v4.2.0 milestone](https://github.com/yourbossdonpely/musecodeicon/milestone/1) now holds only the blocked/heavy remainders (certificate purchase, browser site permissions, packaged macOS/Linux smoke), the [v4.3.0 milestone](https://github.com/yourbossdonpely/musecodeicon/milestone/2) holds polish and performance follow-ups, and [Issues](https://github.com/yourbossdonpely/musecodeicon/issues) holds everything else open.

## Install

Windows: download [`MuseCodeIcon_4.2.4_x64-setup.exe`](https://github.com/yourbossdonpely/musecodeicon/releases/download/v4.2.4/MuseCodeIcon_4.2.4_x64-setup.exe) from the [v4.2.4 release](https://github.com/yourbossdonpely/musecodeicon/releases/tag/v4.2.4), or build one from source (see [From source](#from-source)) — it lands in `apps/desktop/src-tauri/target/release/bundle/nsis/`. **Not** the 58 KB `MuseCLIGUI.exe` attached to the older `v2.6.x` releases: that is the bridge GUI's launcher, needs `muse-bridge.js` and `gui/` beside it, and stops with `Missing file: ...muse-bridge.js` if you run it alone. The desktop installer is self-signed with the author's certificate (DigiCert timestamped, untrusted root — SmartScreen still warns that the publisher is unknown, so click More info, then Run anyway). From 3.2.1 on, the app checks for updates itself on Windows — see Settings → Updates. (On 3.2.0 or earlier? Install 4.2.4 once from here; those versions cannot update themselves.)

MuseCodeIcon bundles its own Node.js, so you only need Muse Code for Windows (`irm https://dev.meta.ai/install.ps1 | iex` in PowerShell) with `muse login` done once. Already run Muse inside WSL2? MuseCodeIcon uses that when native Muse is not installed; set `MUSECODEICON_MUSE_RUNTIME=wsl` to keep WSL when both are, and `MUSECODEICON_WSL_DISTRO=<name>` (for example `Ubuntu-24.04`) to pick the distro instead of WSL's default. MuseCodeIcon uses the login you already have and never stores credentials of its own.

macOS: download `MuseCodeIcon_4.2.4_universal.dmg` from the [v4.2.4 release](https://github.com/yourbossdonpely/musecodeicon/releases/tag/v4.2.4). It runs on Apple Silicon and Intel and is not Apple-notarized. On macOS 15 or later, open MuseCodeIcon once, click Done on the warning, then go to System Settings > Privacy & Security and click Open Anyway. On macOS 14 or earlier, right-click the app, then Open. Or, in Terminal: `xattr -dr com.apple.quarantine /Applications/MuseCodeIcon.app`.

MuseCodeIcon bundles its own Node.js, so you only need the `muse` CLI (`curl -fsSL https://dev.meta.ai/install.sh | bash`) with `muse login` done once, however you installed it. MuseCodeIcon uses the login you already have and never stores credentials of its own.

Linux: download `MuseCodeIcon_4.2.4_amd64.AppImage` from the [v4.2.4 release](https://github.com/yourbossdonpely/musecodeicon/releases/tag/v4.2.4); the same release carries `.deb` and `.rpm` packages for distro installs. The AppImage runs on most distributions (it needs FUSE, `libfuse2`, on some of them). Before the first launch, make it executable and run it (`chmod +x MuseCodeIcon_*.AppImage`, then `./MuseCodeIcon_*.AppImage`), or right-click it in your file manager and allow executing it as a program.

MuseCodeIcon bundles its own Node.js, so you only need the `muse` CLI (`curl -fsSL https://dev.meta.ai/install.sh | bash`) with `muse login` done once, however you installed it. MuseCodeIcon uses the login you already have and never stores credentials of its own.

Scope: the desktop app only (Windows, macOS, Linux). There is no VS Code, Cursor or Windsurf extension in this copy, and none is published for it.

[Discussions](https://github.com/yourbossdonpely/musecodeicon/discussions) is the place for questions and for what you are building with it.

## Docs

This copy has no landing site, guides site, or per-feature docs pages; nothing outside this folder is linked from here. What is here: this README, [`BUILD-LOG.md`](BUILD-LOG.md) — what was copied from upstream, the rename, the updater removal, the Node-sidecar tar fix, the exact build commands and their output, test counts, and the open release blockers — [CONTRIBUTING.md](CONTRIBUTING.md), the subsystem notes in `docs/` ([PROTOCOL.md](docs/PROTOCOL.md), [SKILLS.md](docs/SKILLS.md), [BROWSER.md](docs/BROWSER.md)), and the screenshots in `docs/assets/`, captured from this build.

## From source

Prereqs (source builds and the web app only - the desktop installers bundle Node.js): Node 22+, the `muse` CLI with `muse login` done once (natively or in WSL2 on Windows), and the repo checked out.

```bash
npm install
npm run build --workspace @musecodeicon/daemon --workspace @musecodeicon/ui --workspace @musecodeicon/server
npm run build --workspace @musecodeicon/web

# Web app (serves the built UI plus the API on :3127)
npm run serve --workspace @musecodeicon/web
# open http://127.0.0.1:3127, add a folder, start a thread
```

Projects, pins, thread titles and archive state persist in `~/.musecodeicon/musecodeicon.db` (pass `--data-dir` to the server to move it, or `:memory:` for a throwaway run). Threads you started from the `muse` terminal are discovered automatically and appear under their project.

UI development with hot reload:

```bash
# terminal 1: the API against your real muse
node packages/server/dist/src/cli.js --port 3127
# terminal 2: Vite compiles packages/ui straight from source
npm run dev --workspace @musecodeicon/web
# open http://127.0.0.1:5173
```

No `muse` on this machine? `npm run dev:demo --workspace @musecodeicon/web` runs the same UI against an in-memory client with sample projects and threads, no server needed.

The interface itself lives in `packages/ui` (state model in `src/model`, components in `src/components`); design tokens and the visual system are in src/theme.css and the components under packages/ui/src/components/ (upstream design docs are not included in this copy).

```bash
# Desktop app (dev shell; needs the Tauri prereqs on your OS)
npm run dev --workspace musecodeicon-desktop
```

Releases ride on tags: pushing a `v*` tag that matches `tauri.conf.json` runs `.github/workflows/release.yml`, which builds the Windows installer first, then the universal macOS build and the Linux bundles side by side, and attaches all of them to a GitHub Release. Every release gets a tag; notable merged PRs bump at least the patch version.

From 0.23.8 on, the desktop app checks for updates on launch and every six hours (Settings → Updates, sidebar menu, command palette) against its own `latest.json` feed, signed with its own key — it never pulls another project's releases. Coming from 0.23.7? Install 0.23.8 once manually; that version cannot update itself.

## Remote daemon

The web app can run against a daemon on another machine. Start it there with a token and the origin that will be loading the page:

```bash
node packages/server/dist/src/cli.js --host 0.0.0.0 --port 3127 \
  --token "$(openssl rand -hex 24)" --allow-origin https://musecodeicon.example
```

Then load the page, go to `#/connect`, and give it the address and the token. Both are kept in local storage rather than in the URL: the token is exchanged once for an `HttpOnly` cookie, which is what the event stream authenticates with, since `EventSource` cannot carry a header.

Two things fail closed deliberately:

- An origin that was never passed to `--allow-origin` gets no CORS headers and no answer at all.
- A token in the query string counts only for requests carrying no other site's origin, so a copied link hands over nothing.

Browsers only accept cross-site cookies over HTTPS, so a daemon reached from another origin needs TLS or a tunnel in front of it. On the same machine none of this applies: `#/connect` with an empty address uses the server that served the page, and no token is needed unless one was set.

## What leaves your machine

Your code, prompts, threads and files stay where they are: MuseCodeIcon talks to the `muse` CLI on your own computer, with
your own login, and keeps its state in SQLite beside it. There is no account and no analytics in the app.

The desktop app contacts the GitHub release server only to check for updates (on launch and every six hours, pausable in Settings → Updates). Those requests carry no identity, and there is no install-counting telemetry.

Two features reach further, only when you use them: browsing a page loads it from its own server, like any browser; and a web-research query in the browser tab is sent to TinyFish (`agent.tinyfish.ai`), keyless by default or with your `TINYFISH_API_KEY` when set. Nothing else about your projects rides along with either.

## Legal

- Wrapper clients are the intended path (Meta ships an MIT SDK for building MSP clients). This repo builds on that, and on the open-source CLI client.
- **Name:** `MuseCodeIcon` was chosen to avoid the `Muse` mark. Do not reintroduce `Muse` into the binary name, bundle ID, domain, or title without a trademark review.
- **Never** claim to be official, never bundle credentials, never bypass billing/approvals.
- Contributor-tier reminder: prompts/completions sent on Contributor models may be used to improve Meta's products - surface this in-app before users run it.
- Get a licensed attorney to review before first release. See also: [Meta Brand Resources](https://www.meta.com/brand/resources/meta/our-trademarks), [Muse Code product page](https://developer.meta.com/ai/products/muse-code), [Model API docs](https://dev.meta.ai/docs/coding-agents).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). PRs welcome.

Not a code change? [Discussions](https://github.com/yourbossdonpely/musecodeicon/discussions) takes questions, setups that did not work, and anything you want MuseCodeIcon to do that it does not.

## License

[GNU General Public License v3](LICENSE) © 2026 Don PELY. Based in part on Helicon (MIT) — see the third-party notices in [LICENSE](LICENSE).

