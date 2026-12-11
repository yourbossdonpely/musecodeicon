# Packaged-app smoke protocol (macOS / Linux)

CI launches every bundle headlessly — the macOS `.app` and the extracted
AppImage must answer their own UI on the app's server port — but that proves
start-up, not a real desktop session. This checklist is the manual pass a
maintainer runs on real hardware before calling a release verified on macOS
or Linux (issue #14). Windows has its own item, #1, verified 11 Dec 2026 on a
two-display machine.

## macOS (universal `.dmg`)

- [ ] Install by dragging the app to Applications; first launch shows the
      Gatekeeper flow. On macOS 15+: Done on the warning, then System
      Settings → Privacy & Security → Open Anyway. On macOS 14 or earlier:
      right-click → Open. (Once notarization lands — `docs/SIGNING.md` — this
      step should need nothing.)
- [ ] App reaches its UI with bundled Node (no system Node installed or
      temporarily hidden from PATH).
- [ ] Open a thread, send a turn, answer an approval and a question.
- [ ] Built-in browser pane loads a real site; ask-agent handoff works.
- [ ] Settings → Updates checks against the current release without error.
- [ ] Quit and relaunch: window size/position/maximized state restored.

## Linux (AppImage, `.deb`, `.rpm`)

- [ ] AppImage: `chmod +x`, launch on a distro with FUSE (`libfuse2` where
      required); UI loads with bundled Node.
- [ ] `.deb` on a Debian/Ubuntu-family distro and `.rpm` on an RPM distro:
      install, launch from the desktop menu, binary at `/usr/bin` does not
      collide with the distro's own `node`.
- [ ] Same thread/approval/browser-pane/update pass as macOS.
- [ ] Quit and relaunch: window state restored.

## Recording the outcome

Write the date, machine, OS version and per-item pass/fail in BUILD-LOG.md
under the release it belongs to. Anything failing becomes a fix issue or a
release blocker — not a silent note. If no suitable hardware exists for a
platform, say so on issue #14 instead of implying coverage: an unverified
platform stays explicitly unverified.
