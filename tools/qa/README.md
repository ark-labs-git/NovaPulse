# NovaPulse QA harnesses

Local-only smoke tests that drive the real Electron app with a sandboxed profile.
They never touch real autostart settings and only read the timestamp of the real
`~/.novapulse-config.json` to prove it was not modified.

## Sandbox E2E (source)

```powershell
powershell -ExecutionPolicy Bypass -File .\tools\qa\run-sandbox-e2e.ps1
```

The runner uses `node_modules/electron/dist/electron.exe` and the harness in
`tools/qa/sandbox-e2e.js`. It sets `USERPROFILE`, `APPDATA`, `LOCALAPPDATA` and
`TEMP` to a sandbox before launching, so the app cannot reach the real config.
A `qa-report.json` is written at the end; failures make the script exit 1.

## Packaged E2E

```powershell
powershell -ExecutionPolicy Bypass -File .\tools\qa\run-packaged-e2e.ps1
```

Smoke-tests `dist\win-unpacked\NovaPulse PC.exe` in the same isolated profile.

Both scripts are optional local QA tools. CI currently runs unit tests, lint,
i18n/guide/installer checks and an unpacked build; GUI E2E is not run in CI
because it requires an interactive Windows session.
