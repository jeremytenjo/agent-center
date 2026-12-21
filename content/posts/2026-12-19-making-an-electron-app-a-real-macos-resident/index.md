---
title: Keeping Agent Center running on macOS
type: development-update
status: draft
id: 927539ef-b832-443e-a18b-d2f5da7118a7
schemaVersion: 1
createdAt: 2026-12-19T23:30:00.000Z
updatedAt: 2026-12-21T02:00:00.000Z
description: Agent Center now stays alive in the menu bar on ⌘Q, opens hidden at
  login by default, and includes a pmset-verified Keep Mac awake switch.
tags:
  - agent-center
  - macos
  - electron
media:
  - path: keep-awake.mp4
    alt: 'Turning on Keep Mac awake in Agent Center''s Permissions settings, which validates the power assertion with pmset, in a temporary demo project with fictional data.'
---

If you run background agents, scheduled jobs, or a global launcher on your Mac, accidentally hitting `⌘Q` shouldn't kill everything mid-run. Today I wired up the OS-level details to make Agent Center behave like a proper macOS resident.

![Keep Mac awake checks itself with pmset](keep-awake.mp4)

On macOS, `⌘Q` now closes your open windows and hides the Dock icon while keeping Agent Center running in the menu bar. When you actually want to shut it down, **Quit** in the menu bar menu does a real exit.

New installs also turn **Open at login** on by default, starting hidden in the menu bar so the Project Wheel is ready as soon as you log in. Existing saved settings keep whatever you already picked.

Under **Settings → Permissions**, there's now a **Keep Mac awake** switch. Turn it on and Agent Center holds a `prevent-app-suspension` power assertion for as long as it's running — your display can still sleep while agents and scheduled jobs keep going.

Instead of assuming the assertion worked, toggling it on runs `pmset -g assertions` and checks that Agent Center's process is actually listed. If the check fails, it releases the assertion, flips the switch back off, and shows the error, with a **Validate** button to re-check on demand.

Where do you land on `⌘Q` for menu-bar apps — keep running in the background, or always quit?
