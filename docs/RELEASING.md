# Release process

## Current availability

NovaPulse for Windows is the stable desktop release. NovaPulse Mobile has an Android preview APK on GitHub. iOS source is included in `mobile/`, but there is no installable iPhone release. macOS and Linux desktop versions are in development.

## How approved updates are published

Ordinary commits pushed to main run the existing continuous-integration workflow but do not publish an application update. A public release is created only when an approved version tag such as v1.0.2 is pushed.

For an update you have approved:

1. Update the version in the root package.json and add release notes to CHANGELOG.md.
2. Commit and push the source changes to main.
3. Create and push a matching tag, such as v1.0.6 for version 1.0.6.
4. GitHub Actions builds the Windows installer, then publishes the .exe, its update metadata, and its block map as a GitHub Release.

The repository README links directly to the latest stable Windows installer and to the current Android preview. No release is created by a normal source-code push.

## Mobile Android preview

The mobile app is in `mobile/`. Keep `mobile/package.json`, `mobile/package-lock.json`, and `mobile/app.json` on the same version. Update `mobile/README.md`, `mobile/CHANGELOG.md`, and the Android links in the root `README.md` for each public preview.

After the mobile changes are on `main`, push a matching tag such as `mobile-v0.4.0`. The `mobile-android-preview.yml` workflow runs the mobile type check and tests, builds an APK, and publishes it as a prerelease with `latest=false`. Verify the workflow and the APK asset before announcing the download. The Windows stable release remains the repository's latest stable release.

The Android app checks GitHub Releases for a newer mobile preview. Its update button downloads the matching APK into NovaPulse and opens Android's package installer. The user confirms installation, and Android may ask to allow NovaPulse as an install source. No iPhone installable build is published by this workflow.

## App updates

Packaged Windows builds check for updates on startup and every six hours while online. They download the latest published release in the background. Once downloaded, NovaPulse restarts automatically after 30 seconds to install the update. Quitting earlier also installs the downloaded update. This process does not restart Windows.

Version 1.0.2 fixed a JavaScript syntax error that affected the version 1.0.1 updater. Installations that still run 1.0.1 need to install a working Windows release manually once. Later Windows updates can then use the in-app updater. macOS auto-updates require Apple code signing and are not enabled while the macOS version is in development. Linux distribution builds are also still in development.

## Build locally

On Windows, run npm install, then npm run dist.

The installer is written to dist/NovaPulse-Windows-Setup.exe.

## Distribution notes

- Keep the GitHub repository public so installed apps can read public Releases without a user token.
- The GitHub Actions release workflow needs only the repository's built-in GITHUB_TOKEN permission to publish Releases.
- The release workflow runs the same lint, tests, translation audit, guide check, and installer check as continuous integration. A failing check stops the build and the publication.
- The release workflow runs `npm install` and commits an updated `package-lock.json` to `main` before building when the lockfile needs synchronization.
- The installer is currently unsigned; Windows SmartScreen may show a warning until a code-signing certificate is configured.
- Do not describe the Android preview as a stable mobile release. Do not claim that an iPhone installable build is available until one is built and published.
- Keep the Windows release stable and the Android mobile preview separate, with `latest=false` on mobile releases.
