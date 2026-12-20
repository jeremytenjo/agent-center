---
title: 'One place to debug Agent Center'
type: 'development-update'
status: 'draft'
id: '05771bf3-fcee-46bb-a068-9d2ecd9c3e26'
schemaVersion: 1
createdAt: '2026-12-20T21:20:48.548Z'
updatedAt: '2026-12-20T21:20:48.548Z'
description: 'Consolidated project servers, agent processes, jobs, logs and app updates under Debug settings.'
tags:
  - agent-center
  - diagnostics
  - developer-tools
---

I added a shared Debug view in Agent Center so I can inspect what's running without piecing it together from several places.

Under Settings → Debug, you can check project servers and occupied ports, agent and terminal processes, background jobs, logs, database health, worktrees and app updates.

A project selector lets you inspect another running project's server from the same view. The server section includes response times and start, stop or restart controls for managed workspace servers.

The actions call the existing runtime and workspace services. That keeps recovery in the same paths as the normal controls, while putting the evidence and the relevant action next to each other.
