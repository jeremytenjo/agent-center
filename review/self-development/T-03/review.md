# T-03 review: Run and mirror an Electron preview

Reviewer: claude-review (self-review under the human's standing authorization; same model as the implementer).

Diff: src/core/repositories/electronApp/electronApp.ts, src/server/electronPreview/electronPreview.ts, tests/electronPreview.test.ts, src/server/agentCenterApi.ts — all T-03 writable files.

## AC-03 (server part)

- Detection: projects without an electron dependency get no preview; an npm script that runs Electron is preferred (Agent Center resolves to `desktop`), then the package `main` through the Electron binary; otherwise a clear message.
- Isolation: the launch plan passes `--remote-debugging-port` and `--user-data-dir`, sets AGENT_CENTER_USER_DATA, and strips every AC_* / AGENT_CENTER_* variable, ELECTRON_RUN_AS_NODE, and PORT from the host.
- Dependencies: a worktree links the main checkout's node_modules only when package-lock.json matches; otherwise npm ci runs with its output in the preview log (Q-01). For generic projects the main checkout plays the role the host snapshot plays for Agent Center.
- Mirror and input: DevTools targets are skipped; the first page is mirrored with Page.startScreencast and frames are acknowledged; mouse, key, and text input map to Input.*; Show Window calls Page.bringToFront; another window can be selected.
- Lifecycle: stop kills the process group (SIGKILL after 5 s); the project server's shutdown and close hooks stop every preview; removing a workspace stops its preview; an app that exits reports its code and output; an app that never opens a window reports that and is stopped before a new start.
- API: GET/POST /api/electron-preview, POST /api/electron-preview/input (strict zod schemas), GET /api/electron-preview/stream (SSE status and frames).

## Real Electron check (AS-02)

A real Electron 45 app was started through the manager: first frame after 724 ms, a mirrored click changed the button to "Clicked" with the next frame 15 ms after the input, no frames while idle, and stop ended the app. Screenshots: real-electron-before-click.jpg, real-electron-after-click.jpg. Frames are 2x device pixels; input uses the CSS size the frame reports (metadata deviceWidth/deviceHeight).

## Findings

- fixed: starting again after "never opened a window" left the first app running; it is now stopped first (test added).
- info: for Agent Center, the mirror shows the main window's web contents; native preview views layered over it by the host are not part of that target's screencast.
- info: apps whose start script does not forward extra arguments to Electron cannot open the debugging port; they get an explicit error.
