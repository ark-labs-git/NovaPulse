# Changelog

All notable changes to NovaPulse PC are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Fixed
- Defer loading the Electron updater until a packaged app starts, so Node.js checks can import the update service.

## [1.0.2] - 2026-12-18

### Fixed
- Fixed a JavaScript syntax error in the update service that prevented version 1.0.1 from starting.
- Restored startup update checks and the app's ability to install later releases.

## [1.0.1] - 2026-12-17

### Added
- Windows automatic update checks and background downloads from public GitHub Releases.
- A prominent direct link to the Windows installer on the repository landing page.
- A Windows-only release workflow; macOS and Linux remain in development.

### Changed
- The Windows release installer now uses the stable filename NovaPulse-Windows-Setup.exe.

## [1.0.0] - 2026-12-15

### Added
- Phase 1 automation: junk monitor, scheduled clean, low-disk guard, watchdog
  and browser-privacy cleanup on exit.
- Phase 2 driver/device assistant: read-only inventory, signature and age
  checks, official Windows Update / Device Manager launchers and a guarded
  restore-point action.
- Seven premium colour palettes alongside the original Monochrome dark/light
  themes, with a complete 17-language interface.
- Automation **Run now** actions and a visible last browser-exit clean date.
- Read-only network diagnostics with a safe DNS/ARP cache refresh.
- Recovery and system shortcut buttons that only open whitelisted Windows
  screens.
- Local QA harnesses in `tools/qa/` and GitHub Actions CI.

### Safety
- Temporary cleanup only removes files older than 24 hours; unreadable
  timestamps are kept.
- Browser cache targets never include a Firefox or Chromium profile root.
- Turbo restores the user's original power plan and never resets Winsock.
- Closing helper applications requires confirmation and only targets detected
  running processes.
- A missing updater feed is reported as unavailable, not as an error.
- No unsigned driver is ever downloaded or installed automatically.

### Changed
- English is the source locale; all 17 locales are checked for key parity.
- The installer keeps 17 NSIS languages, the custom first page and offline
  multilingual assets.
