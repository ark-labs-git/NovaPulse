# NovaPulse PC

<p align="center">
  <a href="https://github.com/ark-labs-git/NovaPulse/releases/latest/download/NovaPulse-Windows-Setup.exe"><strong>Download NovaPulse for Windows (.exe)</strong></a>
  <br>
  <a href="https://github.com/ark-labs-git/NovaPulse/releases/tag/mobile-v0.2.0"><strong>NovaPulse Mobile for Android — Preview downloads</strong></a>
  <br>
  <a href="https://github.com/ark-labs-git/NovaPulse/releases/download/mobile-v0.2.0/NovaPulse-Mobile-Android-0.2.0.apk">Direct APK download</a>
</p>

<p align="center">Android preview for testing. iPhone builds are not yet available.<br>macOS and Linux versions are in development.</p>

NovaPulse PC is a desktop application for viewing PC health information and running selected maintenance actions. The project is built with Electron and JavaScript. It does not require Java.

## Platform availability

| Platform | Status |
| --- | --- |
| Windows | Available; distributed as a GitHub Release installer (`.exe`) |
| macOS | In development; no public installer yet |
| Linux | In development; no public package yet |
| Android | Preview APK for testing, linked above |
| iOS | Mobile source available; no installable build published |

NovaPulse Mobile is a separate Android and iOS app in [mobile/](mobile/README.md).
Open the Android preview release above and select `NovaPulse-Mobile-Android-0.2.0.apk`
under Assets. If the GitHub app does not open the download, open the release page
in your phone's browser. iPhone testing requires
an appropriate Apple distribution method or a compatible Expo Go development session.

Do not describe a platform as available until its build has been created and published.

## Download and installation

Download the Windows installer from the link at the top of this page, or choose the latest version on [GitHub Releases](https://github.com/ark-labs-git/NovaPulse/releases). The direct link always points to `NovaPulse-Windows-Setup.exe` from the latest release.

NovaPulse is currently distributed as an unsigned Windows installer. Windows may show a SmartScreen warning before the app is signed with a code-signing certificate.

### Repairing installations of version 1.0.1

Version 1.0.1 contains a JavaScript syntax error in the update service. That error can stop the app during startup, before its automatic updater begins. Once version 1.0.2 is available, anyone affected must download and run the new installer manually one time. After installing a working version, later published updates can install through NovaPulse.

## Features

- Hardware diagnostics and CPU, GPU, memory, and storage scores
- One-click cleanup of eligible temporary files
- Live CPU, memory, and disk metrics
- Local CPU and memory history with session averages, peaks, and CSV export
- Read-only driver and device inventory with links to official sources
- Network diagnostics and selected DNS/ARP cache refresh actions
- Optional maintenance automation and a reversible high-performance mode
- 17 interface languages, themes, and color palettes
- Exportable system reports and benchmark score cards

## Safety behavior

- Temporary cleanup keeps files newer than 24 hours.
- Browser profiles, passwords, and bookmarks are not cleanup targets.
- Driver and device checks are read-only; NovaPulse does not install unsigned drivers.
- Network refresh actions do not reset Winsock or change network settings.
- The high-performance mode restores the original power plan when turned off.

Keep these guarantees accurate when changing features or writing product descriptions. Review the relevant implementation before expanding any claim.

## Automatic updates

Packaged Windows builds check for updates at startup and every six hours while online. They download approved releases from this public GitHub repository. After downloading, NovaPulse restarts automatically after 30 seconds to install the update. Quitting earlier also installs the downloaded update.

The release must include all three update assets: `NovaPulse-Windows-Setup.exe`, `NovaPulse-Windows-Setup.exe.blockmap`, and `latest.yml`. A normal commit to `main` does not publish an application update.

## Development setup

### Requirements

- Windows for building the Windows installer
- Node.js 20 (the GitHub workflows use Node.js 20)
- npm

### Run the app locally

From the repository root:

```powershell
npm install
npm start
```

### Build the Windows installer

On Windows, run:

```powershell
npm run dist
```

The installer is written to `dist/NovaPulse-Windows-Setup.exe`.

### Existing quality checks

```powershell
npm run lint
npm test
npm run audit:i18n
npm run check:guide
npm run check:installer
```

GitHub Actions also builds an unpacked Windows app on source pushes. The release workflow builds the distributable installer when a version tag is pushed.

## Project map

| Path | Purpose |
| --- | --- |
| `src/main/` | Electron main process, application startup, native windows, services, and IPC handlers |
| `src/main/services/` | Hardware/system information, cleanup, settings, updater, watchdog, and other application services |
| `src/preload/` | Narrow, context-isolated bridge between the renderer and main process |
| `src/renderer/` | User interface and browser-side application code |
| `src/shared/` | Shared utilities, internationalization, and locale files |
| `src/tests/` | Existing automated test scripts run by `npm test` |
| `assets/` | Application icons and Windows installer assets |
| `docs/` | Product and maintainer documentation, including the release process |
| `.github/workflows/ci.yml` | Source quality checks and unpacked Windows build |
| `.github/workflows/release.yml` | Quality checks, Windows installer build, and GitHub Release publication |
| `package.json` | App metadata, dependencies, commands, and Electron Builder configuration |
| `CHANGELOG.md` | User-facing changes by application version |

## Release process

The application version is the `version` field in the root `package.json`. The release tag must match it exactly: version `1.0.2` uses tag `v1.0.2`.

For each approved application update:

1. Make and review the code change. Update this README or other user documentation when behavior or setup changes.
2. Update `package.json` and add a dated entry to `CHANGELOG.md`.
3. Run the relevant existing checks and resolve build or quality failures.
4. Commit and push the source to `main`.
5. Create and push a matching `vX.Y.Z` tag only after the project owner explicitly approves publishing that change.
6. `.github/workflows/release.yml` builds the Windows installer and publishes the installer, block map, and `latest.yml` to a GitHub Release.
7. Confirm that the GitHub Actions run succeeded and the release has all three assets before saying the update is available.

The repository is `ark-labs-git/NovaPulse`. Keep it public so installed apps can read public Releases without a user token. The release workflow uses the repository's built-in `GITHUB_TOKEN`.

Do not publish an app update just because code was changed, a bug was reported, or a local build succeeded. The owner must explicitly authorize the release. In the owner's workflow, **“OK, mets cette modif dans la mise à jour”** is an explicit publishing instruction. A request to diagnose or fix something by itself is not a release instruction.

For more release details, see [Release process](docs/RELEASING.md).

## Notes for future AI coding assistants

- Read this README, `docs/RELEASING.md`, `CHANGELOG.md`, and the relevant GitHub workflow before changing release or update behavior.
- Treat this repository's current Windows app as the only shipped product. Keep macOS/Linux marked in development and Android/iOS marked planned until actual releases exist.
- Preserve the safety behavior above and existing user settings unless the owner asks for a change.
- Keep user-facing text professional and understandable. English is the repository's primary documentation language; preserve all supported translations when changing localized interface text.
- Keep application code, package version, changelog, and installer metadata consistent.
- The update service also exposes version comparison to Node.js checks. Keep Electron updater initialization inside the packaged app startup path.
- Do not commit credentials, private user data, local build output, or generated user-specific files.
- Ask the owner before publishing an application release. A pushed source commit is not the same thing as a published app update.

## Documentation

- [Privacy](PRIVACY.md)
- [Changelog](CHANGELOG.md)
- [Release process](docs/RELEASING.md)
- [Download guide](download-guide/)

## License

MIT — NovaPulse Team
