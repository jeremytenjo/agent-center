---
title: Mark HQ pages as important
type: development-update
status: scheduled
id: a1f4c820-6b9e-4d3a-9e12-7c5b2f8d4a01
schemaVersion: 1
createdAt: 2026-12-24T13:51:10.000Z
updatedAt: 2026-12-29T16:39:15.246Z
description: Right-click any HQ page to star it as important and surface a count
  badge on the HQ tab.
tags:
  - agent-center
  - hq
  - organization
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
Some HQ pages are reference docs you only check once in a while. Others are active notes or decisions you want right in front of you.

Right-click any page in the HQ sidebar and pick "Mark as important" (or "Remove important" to clear it). Important pages get a yellow star next to their title in the sidebar.

The HQ tab also shows a badge with the total number of important pages, including ones nested inside folders or under other pages. Because the flag is saved in the page's front matter, it stays tracked with the project instead of living only in local app state.