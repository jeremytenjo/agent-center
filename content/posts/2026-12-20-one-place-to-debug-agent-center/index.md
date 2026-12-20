---
title: 'One place to debug Agent Center'
type: 'development-update'
status: 'draft'
id: '05771bf3-fcee-46bb-a068-9d2ecd9c3e26'
schemaVersion: 1
createdAt: '2026-12-20T21:20:48.548Z'
updatedAt: 2026-12-20T23:20:13.676Z
description: 'Consolidated project servers, agent processes, jobs, logs and app updates under Debug settings.'
tags:
  - agent-center
  - diagnostics
  - developer-tools
---

I added a shared Debug view in Agent Center so you can see what's running and find the relevant recovery controls in one place.

Open Settings → Debug to check project servers and occupied ports, agent and terminal processes, background jobs, logs, database health, worktrees and app updates.

If you're investigating another running project, pick it from the project selector. You can see server response times and start, stop or restart managed workspace servers from that view.

The controls use the same runtime and workspace services as the rest of the app. I wanted the diagnostics close to the actions you reach for when something gets stuck.
