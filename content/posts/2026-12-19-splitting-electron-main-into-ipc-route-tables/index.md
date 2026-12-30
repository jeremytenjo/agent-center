---
title: Breaking up Electron’s main.ts
type: article
status: published
id: cc4e0824-daab-489b-9e0b-b9782140f653
schemaVersion: 1
createdAt: 2026-12-19T23:30:00.000Z
updatedAt: 2026-12-25T15:14:49.214Z
description: Refactored Agent Center's Electron main process into a 417-line
  composition root with Zod-validated IPC route tables and contract tests.
tags:
  - agent-center
  - electron
  - architecture
  - testing
media:
  - path: ipc-route-tour.mp4
    alt: "Walking through excerpts of Agent Center's real desktop source in its
      editor: the registerIpcRoutes call in main.ts, the notifications:read
      route, and the sender and Zod argument checks. Shown in a temporary demo
      project."
publications:
  - destination: portfolio
    status: published
    publishedAt: 2026-12-25T14:43:00.000Z
    url: https://www.jeremytenjo.com/blog/breaking-up-electrons-main-ts
    verification: verified
  - destination: x
    accountId: 7061baeb-e02b-4231-aa2e-1d1ad181a987
    status: published
    scheduledAt: 2026-12-28T22:00:00.000Z
    publishedAt: 2026-12-25T15:03:00.000Z
    url: https://x.com/jeremy_tenjo/status/2136478468217160125
    externalId: "2136478468217160125"
    verification: verified
  - destination: dev-to
    status: published
    publishedAt: 2026-12-25T18:55:03.000Z
    url: https://dev.to/jeremytenjo/breaking-up-electrons-maints-3803
    externalId: "5370747"
    verification: verified
  - destination: bluesky
    status: published
    publishedAt: 2026-12-30T21:13:25.140Z
    url: https://bsky.app/profile/jeremytenjo.bsky.social/post/3n5w3kdfxvc24
    externalId: at://did:plc:iia7ndjz6ootndiafj5ojpxg/app.bsky.feed.post/3n5w3kdfxvc24
    verification: verified
---

If you've maintained an Electron app for more than a few months, `main.ts` has probably turned into a junk drawer of window helpers and `ipcMain.handle` calls. Agent Center's hit 2,091 lines, so I split it down to a 417-line composition root and moved every desktop IPC handler into declarative route tables.

![From main.ts to one IPC route and its checks](ipc-route-tour.mp4)

Each feature area in `desktop/` now exports a list of routes shaped like `{ channel, mode, sender, args, handle }`, covering both async invoke channels and `sendSync` channels. `desktop/main.ts` just wires up the services and passes those tables to `registerIpcRoutes`.

Before any handler runs, `registerIpcRoutes` checks two things: that the message came from the expected window type (an app window or the Project Wheel overlay) and that the arguments pass their Zod schema. Window cleanup also goes through a single `releasePage` / `releaseWindow` path for close, closed, and host restarts.

To keep it from drifting back, I added contract and architecture tests:

- `tests/desktopIpcContract.test.ts` reads both preload scripts, verifies every channel maps to a matching async or sync route, and fails if any file outside `desktop/ipcRoutes` calls `ipcMain`.
- `tests/architecture.test.ts` caps `desktop/main.ts` at 450 lines and blocks inline IPC routes.
