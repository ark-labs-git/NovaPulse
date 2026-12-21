# Changelog

All notable changes to NovaPulse PC are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [1.0.6] - 2026-12-21

### Added
- Add a themed first-launch introduction with real startup progress and a replay action in Settings.
- Respect reduced-motion preferences and allow users to skip the introduction.

### Fixed
- Set the Windows taskbar relaunch icon explicitly and repair stale NovaPulse Start Menu shortcuts.

## [1.0.5] - 2026-12-20

### Added
- Add a current-session CPU and memory summary with averages, peaks and reset.
- Export the selected performance history period as a CSV file.

### Fixed
- Restart NovaPulse automatically 30 seconds after an update finishes downloading.
- Set the window icon explicitly and refresh the installed Windows shortcut identities.
- Group hardware export formats, adapt settings to available space and remove redundant indicators.

## [1.0.4] - 2026-12-20

### Added
- Added simple and advanced interface profiles, a first-run profile choice, text sizing, high contrast and dashboard customization.
- Added local CPU and memory history with selectable periods and a PDF hardware report.
- Added subtle panel transitions with reduced-motion support.
- Added download progress and a restart action for downloaded NovaPulse updates.

### Fixed
- Display the installed version in update settings immediately.
- Load the Windows tray and notification artwork from a standalone packaged resource.

## [1.0.3] - 2026-12-20

### Added
- Added an interactive tutorial, offered on first launch and available again from Settings.
- Added a feedback form that opens a public GitHub issue draft with the NovaPulse version.
- Added an About & support tab with an ARK LABS introduction, Ko-fi donations and a link to the primarily French-speaking Discord server.

### Fixed
- Load personalized recommendations during startup so the home panel is ready when it opens.
- Translate previously English interface strings in the available languages and refresh cached hardware labels when the language changes.
- Defer loading the Electron updater until a packaged app starts, so Node.js checks can import the update service.
- Returning to automatic language detection keeps the operating-system language after a manual choice.
- The quick panel temperature label and game status follow a language change.
- The quick-launcher button keeps its spacing in Arabic (right-to-left).
- Installing a downloaded update does nothing when the updater was never started.

### Changed
- Added a startup progress screen for initial loading and disabled text selection outside editable fields.
- Expanded the tutorial with animated highlights and chapter navigation across the main controls and tool sections.
- Adapt the main window to narrow, short and wide displays, with a compact navigation menu on small windows.
- Simplified Settings with larger controls and a collapsed section for additional options.
- The Windows release workflow runs lint, tests, the translation audit, and the guide and installer checks before it builds.
- Driver restore points use the English description "NovaPulse - before driver update".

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
