---
title: 'One place to debug Agent Center'
type: 'development-update'
status: 'scheduled'
id: '05771bf3-fcee-46bb-a068-9d2ecd9c3e26'
schemaVersion: 1
createdAt: '2026-12-20T21:20:48.548Z'
updatedAt: 2026-12-22T19:04:26.789Z
description: 'Consolidated project servers, agent processes, jobs, logs and app
  updates under Debug settings.'
tags:
  - agent-center
  - diagnostics
  - developer-tools
media:
  - path: debug-projects.mp4
    alt: 'Settings → Debug in Agent Center, switching from the system overview to
      project servers and picking another project to see its servers and
      recovery controls. The projects and server status are staged, fictional
      data.'
publications:
  - destination: x
    accountId: 7061baeb-e02b-4231-aa2e-1d1ad181a987
    status: scheduled
    scheduledAt: 2026-12-30T18:00:00.000Z
---
When something in Agent Center gets stuck, the first question is always what's actually running. Settings → Debug now answers that in one place, next to the controls to fix it.

![Inspecting another project's servers in Debug settings](debug-projects.mp4)

It shows project servers and occupied ports, agent and terminal processes, background jobs, logs, database health, worktrees and app updates.

To look at another running project, pick it from the project selector. You'll see how fast its servers respond, and you can start, stop or restart them right there.