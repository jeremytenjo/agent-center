---
title: Breaking up Electron’s main.ts
type: article
status: draft
id: cc4e0824-daab-489b-9e0b-b9782140f653
schemaVersion: 1
createdAt: 2026-12-19T23:30:00.000Z
updatedAt: 2026-12-21T02:00:00.000Z
description: Refactored Agent Center's Electron main process into a 417-line composition root with Zod-validated IPC route tables and contract tests.
tags:
  - agent-center
  - electron
  - architecture
  - testing
media:
  - path: ipc-route-tour.mp4
    alt: 'Walking through excerpts of Agent Center''s real desktop source in its editor: the registerIpcRoutes call in main.ts, the notifications:read route, and the sender and Zod argument checks. Shown in a temporary demo project.'
---

If you've maintained an Electron app for more than a few months, `main.ts` has probably turned into a junk drawer of window helpers and `ipcMain.handle` calls. Agent Center's hit 2,091 lines, so today I split it down to a 417-line composition root and moved every desktop IPC handler into declarative route tables.

![From main.ts to one IPC route and its checks](ipc-route-tour.mp4)

Each feature area in `desktop/` now exports a list of routes shaped like `{ channel, mode, sender, args, handle }`, covering both async invoke channels and `sendSync` channels. `desktop/main.ts` just wires up the services and passes those tables to `registerIpcRoutes`.

Before any handler runs, `registerIpcRoutes` checks two things: that the message came from the expected window type (an app window or the Project Wheel overlay) and that the arguments pass their Zod schema. Window cleanup also goes through a single `releasePage` / `releaseWindow` path for close, closed, and host restarts.

To keep it from drifting back, I added contract and architecture tests:

- `tests/desktopIpcContract.test.ts` reads both preload scripts, verifies every channel maps to a matching async or sync route, and fails if any file outside `desktop/ipcRoutes` calls `ipcMain`.
- `tests/architecture.test.ts` caps `desktop/main.ts` at 450 lines and blocks inline IPC routes.

I also cleaned up end-to-end test isolation along the way. Playwright runs now use a fake Tailscale CLI, a free phone gateway port, and isolated runtime folders for Codex and Claude account stores so test runs never touch your real Mac config or login items.

If you ship an Electron app, how do you keep IPC handlers and preloads from drifting apart as the codebase grows?
