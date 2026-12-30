---
title: Open web links in the Agent Center browser
type: development-update
status: scheduled
id: f6c9b375-1a4d-4c8f-8d67-c10a7e3c9f06
schemaVersion: 1
createdAt: 2026-12-24T13:51:10.000Z
updatedAt: 2026-12-29T16:39:15.306Z
description: Web links across Agent Center—including MCP approval cards—now open
  in the built-in browser instead of kicking you out to another app.
tags:
  - agent-center
  - browser
  - mcp
schedule:
  - destination: portfolio
    scheduledAt: 2026-12-31T14:00:00.000Z
    timeZone: America/Toronto
  - destination: dev-to
    scheduledAt: 2026-12-31T14:00:00.000Z
    timeZone: America/Toronto
  - destination: x
    account: x:@jeremy_tenjo
    scheduledAt: 2026-12-31T14:00:00.000Z
    timeZone: America/Toronto
  - destination: bluesky
    account: bluesky:@jeremytenjo
    scheduledAt: 2026-12-31T14:00:00.000Z
    timeZone: America/Toronto
---

Clicking a link inside Agent Center used to kick you out to your Mac's default browser and pull you out of your workspace.

Now the "Open page" button on MCP approval cards opens inside the Agent Center browser, and plain web links across the rest of the app do the same. Hold Command when you click if you still want your default browser.

Three places stayed outside on purpose: phone pairing (which needs your Mac's own browser), Implement-tab links to pages inside the app, and the preview's explicit "Open in default browser" menu option.
