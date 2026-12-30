---
title: Choose which accounts each project publishes to
type: development-update
status: scheduled
id: 9fdc539f-b374-40e2-9a10-5f19a4dbb10d
schemaVersion: 1
createdAt: 2026-12-28T23:45:00.000Z
updatedAt: 2026-12-29T16:39:15.382Z
description: Global social accounts are now opt-in per project, and each project
  can link its own portfolio so the Publish menu and Content Agent only touch
  the accounts it uses.
tags:
  - agent-center
  - content-studio
  - publishing
media:
  - path: 01 - Select a global account for a project.mp4
    alt: A demo storefront project in Agent Center with a fictional global X account
      (@storefront_dev). Under Publishing Accounts, clicking Use in this project
      enables the global account for this project only, and clicking Remove
      deselects it without disconnecting it globally.
schedule:
  - destination: portfolio
    scheduledAt: 2027-01-01T14:00:00.000Z
    timeZone: America/Toronto
  - destination: dev-to
    scheduledAt: 2027-01-01T14:00:00.000Z
    timeZone: America/Toronto
  - destination: x
    account: x:@jeremy_tenjo
    scheduledAt: 2027-01-01T14:00:00.000Z
    timeZone: America/Toronto
  - destination: bluesky
    account: bluesky:@jeremytenjo
    scheduledAt: 2027-01-01T14:00:00.000Z
    timeZone: America/Toronto
---
When you work across multiple repos, you don't want every project seeing all your social accounts.

![Selecting and removing a global social account for one project under Publishing Accounts](01%20-%20Select%20a%20global%20account%20for%20a%20project.mp4)

Global accounts are now opt-in per project, and a project can link its own portfolio. The Publish menu only shows accounts that project uses.
