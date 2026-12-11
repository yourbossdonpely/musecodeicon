# Signing runbook — Windows certificates and macOS notarization

Status today: Windows installers are signed in CI with the author's self-signed
certificate (imported from `WINDOWS_CERTIFICATE` secrets); macOS builds are
ad-hoc signed (`signingIdentity: "-"` in `tauri.macos.conf.json`), not
notarized. The in-app updater's minisign key is a separate thing — see
`CONTRIBUTING.md` "Versioning" for those secrets (`TAURI_SIGNING_PRIVATE_KEY*`,
`~/.tauri/musecodeicon.key`). This file covers code-signing certificates only.

Everything below is blocked on purchases/identity, not code. The CI hooks for
Apple already exist and are inert until the secrets are set.

## Windows: OV/EV certificate (zero-warning SmartScreen)

1. Buy an OV (or EV) code-signing certificate from a public CA. EV needs a
   hardware token/HSM at some CAs — ask for a cloud/HSM-backed cert if offered,
   since CI cannot use a USB token.
2. Export it as a `.pfx` with its password. Base64-encode the file (one line):
   `base64 -w0 cert.pfx`.
3. Set the existing repo secrets (Settings → Secrets and variables → Actions):
   - `WINDOWS_CERTIFICATE` — the base64 `.pfx`
   - `WINDOWS_CERTIFICATE_PASSWORD` — the pfx password
4. Cut a release and verify: the installer is signed by the CA-issued subject,
   SmartScreen shows the verified publisher with no "unknown publisher" warning
   on a clean machine, and the hash matches `SHA256SUMS`.
5. Renewal: CAs reissue yearly (EV ~1–2 years). Re-export and replace both
   secrets; old releases keep their signatures (timestamped at signing).

## macOS: Developer ID + notarization

1. Enroll in the Apple Developer Program (paid, yearly).
2. In the Apple Developer portal, create a **Developer ID Application**
   certificate, download it, and import it into a local keychain. Export the
   certificate **with its private key** as a `.p12`, password-protected.
   Base64-encode it one line: `base64 -w0 signing.p12`.
3. Create an app-specific password for notarization (appleid.apple.com →
   Sign-In and Security → App-Specific Passwords) — the notarytool credential.
4. Set the repo secrets:
   - `APPLE_CERTIFICATE` — base64 `.p12`
   - `APPLE_CERTIFICATE_PASSWORD` — the p12 password
   - `APPLE_ID` — the Apple ID email for notarization
   - `APPLE_PASSWORD` — the app-specific password
   - `APPLE_TEAM_ID` — your 10-character Team ID
5. Cut a release. The macOS job notices all five secrets and, only then:
   imports the certificate into a throwaway CI keychain, patches
   `tauri.macos.conf.json` in the runner workspace (signing identity = the
   imported Developer ID, `hardenedRuntime: true`), exports
   `APPLE_ID`/`APPLE_PASSWORD`/`APPLE_TEAM_ID` for the bundle step, and Tauri
   notarizes the app and dmg during bundling. With any secret missing, the job
   is byte-for-byte today's ad-hoc flow.

Verify a notarized release before announcing it:

- `spctl --assess --type execute MuseCodeIcon.app` passes on a Mac.
- `xcrun stapler validate MuseCodeIcon.app` and the `.dmg` validate.
- First launch needs no Gatekeeper override.
- The downloaded dmg still hashes to what `SHA256SUMS` carries.

When the first notarized release ships, flip the hardcoded texts that still
say "not notarized yet": the macOS `releaseBody` in
`.github/workflows/release.yml` and the macOS notes in both READMEs.

Renewal: Developer ID certificates expire ~1–5 years out (check the portal);
membership must stay active for notarization to keep working. Rotate by
re-exporting the new certificate and replacing the secrets above.
App-specific passwords can be revoked anytime at appleid.apple.com — replacing
`APPLE_PASSWORD` is the whole rotation.

## What not to rotate lightly

- The minisign updater key (`TAURI_SIGNING_PRIVATE_KEY*`): changing it breaks
  update verification for every installed copy. It is not part of certificate
  renewal above.
- `WINDOWS_CERTIFICATE*` while a release is mid-flight: the three platform
  jobs publish into one release; rotate between releases, not during one.
