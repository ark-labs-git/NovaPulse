# Release checklist

This project has no live release pipeline yet. Use this checklist before
publishing a public installer.

## 1. Quality gates

Run on Windows from the project root:

```powershell
npm ci
npm run lint
npm test
npm run audit:i18n
npm run check:guide
npm run check:installer
```

Optional GUI smoke (interactive session, no CI):

```powershell
powershell -ExecutionPolicy Bypass -File .\tools\qa\run-sandbox-e2e.ps1
```

## 2. Build

```powershell
npm run dist
```

Verify `dist\NovaPulse PC Setup <version>.exe` metadata, languages and hash.
The current installer is unsigned; SmartScreen warnings are expected until a
code-signing certificate is configured.

## 3. GitHub release / updater feed

The updater reads `https://api.github.com/repos/novapulse/novapulse-pc/releases/latest`.
That feed currently returns 404; the app intentionally degrades to
"unavailable". Before publishing:

1. Create or rename the public repository to `novapulse/novapulse-pc`.
2. Attach the installer to a GitHub release tagged `v<version>`.
3. Confirm `checkForUpdates()` returns the release and that the release page
   fallback opens correctly.
4. Update `DOWNLOAD_URL` in `download-guide/guide.js` to the release asset.

## 4. Distribution

- Attach the installer to the GitHub release.
- Copy the release notes from `CHANGELOG.md`.
- Link `PRIVACY.md` from the download guide and repository.
- Never claim the installer is signed or notarised until signing is configured.
