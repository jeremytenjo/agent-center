# T-06 review: Add host update controls to the title bar

Reviewer: claude-review (self-review under the human's standing authorization; same model as the implementer).

Diff: src/components/HostUpdateControls/HostUpdateControls.tsx, src/components/DesktopTitleBar/DesktopTitleBar.tsx, tests/hostUpdateUi.test.ts — all T-06 writable files.

## AC-04 (UI part)

- The control appears only inside a project whose repository is the host's (host:status isHostProject), never on the Projects screen or Agent Center settings.
- States: running from source (offers Pin to Main and Restart), update available (highlighted count, Update to <commit> and Restart, Roll Back when a previous snapshot exists), up to date (shows the commit, Roll Back when available).
- Both actions go through a confirmation dialog; a refusal (for example a running agent) is shown in the title bar with Electron's IPC prefix removed, and the status refreshes.

## Live check

With the desktop bridge stubbed in the browser pane: the title bar showed "9 updates"; the menu offered Update to 2ddbd87 and Roll Back to ce2864d (update-menu.jpg); choosing Update opened the confirmation (update-confirm.jpg); confirming with a bridge that refuses showed "An agent is still running in mailboxi…" (update-refused.png). The real update/restart path is T-04's IPC plus T-01's start.ts restart; it was not triggered against the user's running host.

## Findings

- warning: the known flaky terminal test failed once in the full run (628/629); three solo reruns passed (flaky-terminal-reruns.log). Unrelated to this change.
