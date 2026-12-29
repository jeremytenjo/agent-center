---
title: Right-click to copy images from notes
type: development-update
status: scheduled
id: d4a7f153-9e2b-4a6d-8b45-af8e5c1a7d04
schemaVersion: 1
createdAt: 2026-12-24T13:51:10.000Z
updatedAt: 2026-12-29T16:39:15.204Z
description: Right-clicking an image inside a note now lets you copy it straight
  to your clipboard.
tags:
  - agent-center
  - notes
  - clipboard
schedule:
  - destination: portfolio
    scheduledAt: 2026-12-30T14:00:00.000Z
    timeZone: America/Toronto
  - destination: dev-to
    scheduledAt: 2026-12-30T14:00:00.000Z
    timeZone: America/Toronto
  - destination: x
    account: x:@jeremy_tenjo
    scheduledAt: 2026-12-30T14:00:00.000Z
    timeZone: America/Toronto
---
When you drop a screenshot or diagram into a note, getting it back out to paste somewhere else shouldn't mean hunting for the file on disk.

Right-clicking an image in a note now shows a "Copy" option that puts the image straight on your clipboard. It works for images for now; copying other file types from notes isn't supported yet.