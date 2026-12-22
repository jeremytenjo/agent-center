---
title: Keeping Agent Center running on macOS
type: development-update
status: scheduled
id: 927539ef-b832-443e-a18b-d2f5da7118a7
schemaVersion: 1
createdAt: 2026-12-19T23:30:00.000Z
updatedAt: 2026-12-22T19:04:26.779Z
description: Agent Center now stays alive in the menu bar on ⌘Q, opens hidden at
  login by default, and includes a pmset-verified Keep Mac awake switch.
tags:
  - agent-center
  - macos
  - electron
media:
  - path: keep-awake.mp4
    alt: 'Turning on Keep Mac awake in Agent Center''s Permissions settings, which
      validates the power assertion with pmset, in a temporary demo project with
      fictional data.'
publications:
  - destination: x
    accountId: 7061baeb-e02b-4231-aa2e-1d1ad181a987
    status: scheduled
    scheduledAt: 2026-12-28T14:00:00.000Z
---

If you run background agents, scheduled jobs, or a global launcher on your Mac, accidentally hitting `⌘Q` shouldn't kill everything mid-run. So Agent Center now behaves like a proper menu bar app.

![Keep Mac awake checks itself with pmset](keep-awake.mp4)

On macOS, `⌘Q` now closes your open windows and hides the Dock icon while keeping Agent Center running in the menu bar. When you actually want to shut it down, **Quit** in the menu bar menu does a real exit.

New installs also turn **Open at login** on by default, starting hidden in the menu bar so the Project Wheel is ready as soon as you log in. Existing saved settings keep whatever you already picked.

Under **Settings → Permissions**, there's now a **Keep Mac awake** switch. Turn it on and your Mac stays awake for as long as Agent Center is running. The display can still sleep while agents and scheduled jobs keep going.

It doesn't just assume that worked. Turning it on runs `pmset -g assertions` and checks that macOS actually lists Agent Center as keeping the Mac awake. If it isn't listed, the switch flips back off and shows the error, and a **Validate** button re-checks whenever you like.
