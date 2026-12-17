# Privacy policy — NovaPulse PC

NovaPulse PC is a local Windows optimizer and benchmark tool. This policy
explains what the application reads, what it stores and what it never does.

## Data stored on your device

- Preferences (theme, palette, language, startup option, automation settings,
  watchdog state, Turbo's original power plan and cleanup categories) are kept
  in `~/.novapulse-config.json`.
- The action history and the application log are local files under the same
  user profile. The history can be cleared from the History panel.
- No account, telemetry endpoint or analytics service is bundled.

## Information read from your system

- Hardware, disks, processes and power-plan information from Windows APIs.
- Driver inventory from Windows CIM classes (`Win32_PnPSignedDriver`,
  `Win32_PnPEntity`), read only.
- Active network adapters, gateway and DNS server addresses when you run
  **Network diagnostics**. A DNS lookup to `dns.google` and a ping to your own
  gateway are used only to report connection status.
- Browser cache locations to display sizes and clean selected caches. Passwords,
  bookmarks and browser profile roots are never targeted.

## Network access

- The updater checks the configured GitHub release feed, with a 15-second
  timeout. A missing feed is treated as "unavailable" and never installs
  anything.
- WinGet is used only when you explicitly ask to scan or install software
  updates.
- No unsigned driver is downloaded or installed. Driver actions open official
  Windows or manufacturer sources; you decide what to install.

## Cleanup and recovery

- Temporary cleanup skips files newer than 24 hours and unreadable timestamps.
- Browser cache cleanup uses a strict folder allowlist and never deletes a
  Firefox or Chromium profile root.
- Turbo never resets Winsock. It restores your original power plan when turned
  off.
- Restore points use Windows' native `Checkpoint-Computer` and require
  administrator rights.
- Network diagnostics never resets Winsock, proxies or adapters.

## Your choices

You can disable automation, scheduled cleanup, low-disk alerts, watchdog,
browser-exit cleanup and startup launch at any time in Settings. You can clear
the local history at any time. Uninstalling NovaPulse removes the application
files; preferences can be removed manually from your user profile.

Questions about this policy should be sent to the project maintainers through
the repository's issue tracker.
