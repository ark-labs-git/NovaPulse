# Release process

## Current availability

The Windows installer is the only NovaPulse version currently available. macOS and Linux versions are in development. Android and iOS versions are planned.

## How approved updates are published

Ordinary commits pushed to main run the existing continuous-integration workflow but do not publish an application update. A public release is created only when an approved version tag such as v1.0.2 is pushed.

For an update you have approved:

1. Update the version in the root package.json and add release notes to CHANGELOG.md.
2. Commit and push the source changes to main.
3. Create and push a matching tag, for example v1.0.2 for version 1.0.2.
4. GitHub Actions builds the Windows installer, then publishes the .exe, its update metadata, and its block map as a GitHub Release.

The repository README links directly to the latest NovaPulse-Windows-Setup.exe. No release is created by a normal source-code push.

## App updates

Packaged Windows builds check for updates on startup and every six hours while online. They download the latest published release in the background. Once downloaded, NovaPulse restarts automatically after 30 seconds to install the update. Quitting earlier also installs the downloaded update. This process does not restart Windows.

Version 1.0.1 contains a JavaScript syntax error in the updater module, so it can crash before the updater starts. Affected installations must download and run the 1.0.2 installer manually once. Later updates can then use the in-app updater. macOS auto-updates require Apple code signing and are not enabled while the macOS version is in development. Linux distribution builds are also still in development.

## Build locally

On Windows, run npm install, then npm run dist.

The installer is written to dist/NovaPulse-Windows-Setup.exe.

## Distribution notes

- Keep the GitHub repository public so installed apps can read public Releases without a user token.
- The GitHub Actions release workflow needs only the repository's built-in GITHUB_TOKEN permission to publish Releases.
- The release workflow runs the same lint, tests, translation audit, guide check, and installer check as continuous integration. A failing check stops the build and the publication.
- The release workflow runs `npm install` and commits an updated `package-lock.json` to `main` before building when the lockfile needs synchronization.
- The installer is currently unsigned; Windows SmartScreen may show a warning until a code-signing certificate is configured.
- Do not claim macOS, Linux, Android, or iOS versions are available until their releases are built and published.
