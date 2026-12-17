# NovaPulse

<p align="center">
  <a href="https://github.com/ark-labs-git/NovaPulse/releases/latest/download/NovaPulse-Windows-Setup.exe"><strong>⬇️ Download NovaPulse for Windows (.exe)</strong></a>
</p>

<p align="center"><strong>Windows is the only version currently available.</strong><br>macOS and Linux versions are in development. Android and iOS versions are planned.</p>

NovaPulse is a free PC diagnostics and optimization application.

## Features

- Hardware diagnostics and CPU, GPU, memory, and storage scores
- One-click cleanup of temporary files older than 24 hours
- Live CPU, memory, and disk benchmarks
- Read-only driver and device inventory with links to official sources
- Safe network diagnostics and DNS/ARP cache refresh
- Optional maintenance automation and a reversible high-performance mode
- 17 interface languages, themes, and color palettes
- Exportable system reports and benchmark score cards

## Download

The Windows installer is attached to each [GitHub Release](https://github.com/ark-labs-git/NovaPulse/releases). The download link above always points to the latest Windows installer.

## Automatic updates

Installed Windows copies check for updates when NovaPulse starts and periodically while it is online. They download approved releases in the background and install the update when NovaPulse quits, then restart the app. Older installations must first be replaced once with a release that includes the updater.

## Safety

- Temporary cleanup keeps files newer than 24 hours.
- Browser profiles, passwords, and bookmarks are never cleaned.
- Driver checks are read-only; NovaPulse never installs unsigned drivers.
- Network refreshes do not reset Winsock or change network settings.
- The high-performance mode restores the original power plan when turned off.

## Development

Run npm install and then npm start from the project directory.

Build the Windows installer on Windows with npm run dist.

macOS and Linux builds are in development and are not currently distributed. Android and iOS versions are planned.

## Project documentation

- [Privacy](PRIVACY.md)
- [Changelog](CHANGELOG.md)
- [Release process](docs/RELEASING.md)
- [Download guide](download-guide/)

## License

MIT — NovaPulse Team
