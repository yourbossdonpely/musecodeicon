# Security policy

MuseCodeIcon is an unofficial community project (see the note in
`muse-cli-gui-desktop/README.md`). It runs a local server for the desktop UI and
holds no credentials of its own: it reads your existing `muse login` and never
stores API keys in its own settings.

## Supported versions

Only the newest release receives security fixes. Older installers keep working,
but please upgrade before reporting — an issue against an old version will be
asked to reproduce on the latest release first.

## Reporting a vulnerability

Please do **not** open a public issue for security problems. Use a private
report instead:

- GitHub private vulnerability reporting:
  <https://github.com/yourbossdonpely/musecodeicon/security/advisories/new>

Include what you ran, what you expected the server/app to refuse, and the
smallest request or settings that shows the problem. Never attach real tokens,
API keys, or prompt/thread content — redact first; lengths and booleans are
enough to reproduce server-side behavior.

## Scope notes for reporters

- The local server binds loopback (`127.0.0.1`) by default in the desktop app.
  Non-loopback binds are the remote-daemon mode and require a token; a bind
  that accepts traffic without one is exactly the kind of report we want.
- Credentials must never appear in URLs (the `/api/health` token exchange
  sets an HttpOnly cookie instead of accepting `?token=`).
- The app has no telemetry. Nothing leaves the machine except requests you
  configure yourself (model providers/routers, skill feeds, the in-app
  updater's check against GitHub releases).
