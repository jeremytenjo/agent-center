# T-04 review: Wire the snapshot and Agent Center project into the desktop host

Reviewer: claude-review (self-review under the human's standing authorization; same model as the implementer).

Diff: desktop/main.ts, desktop/preload.ts, src/components/PreviewWorkspace/NativePreview.tsx — all T-04 writable files.

## AC-02 (host part)

- The Projects screen is the `projectsScreen` flag set by switchProject; the three `project === home` checks (tray current project, reveal, remove) use it, so the Agent Center repository can be open as an ordinary project even when the host runs from it.
- `listAgentCenterProject` registers the repository found by `findAgentCenterRepository` once, guarded by a marker file, so removing it is respected. Observed in the real host after its restart: `/Users/jeremytenjo/Dev/agent-center` is listed first in projects.json and the marker exists.

## AC-03 (host part)

- `AGENT_CENTER_USER_DATA` sets the host's user data folder. End-to-end check: the T-03 preview started this repository's `desktop` script; the preview instance came up in 12 s on the Projects screen with only the agent-center project (none of the host's projects), and its projects.json lives under the preview data folder. Screenshot: agent-center-preview-isolated.jpg.
- Previews stop with the project server: stopServer calls /api/desktop/shutdown, which now also closes Electron previews (T-03).

## AC-04 (host part)

- `host:status` reports the repository, whether the host runs from the snapshot, whether the open project is the host repository, and update availability. `host:update` and `host:rollback` refuse with a reason while any registered project has an agent journal in starting/running state with a live owner, then flush sessions, stop the server, and exit with code 75 so desktop/start.ts restarts from the snapshot.

## Findings

- warning (T-01, reopened): bundling main.ts now includes desktop/hostSnapshot, whose desktop build imports esbuild; esbuild must be external in both desktop builds or an update fails at runtime. Also, in source mode start.ts exits on code 75 instead of restarting from the new snapshot. Both are T-01 files; T-01 is reopened to fix them.
- info: main.ts has no unit test harness; evidence is typecheck, the suite, and the real-host and preview observations above.
- info: editing desktop/main.ts restarted the user's source-mode host at 19:22 (the esbuild watcher), which is the behavior this feature removes once the host runs from a snapshot.
