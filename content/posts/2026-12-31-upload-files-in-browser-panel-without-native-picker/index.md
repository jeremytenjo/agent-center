---
title: Upload files in the Browser panel without the native picker
type: development-update
status: scheduled
id: 1c8e4b2a-9f31-4d7c-8e52-3a7b9c1d2e01
schemaVersion: 1
createdAt: 2027-01-01T12:30:00.000Z
updatedAt: 2027-01-01T12:39:14.253Z
description: Agents can now attach files directly in the Browser panel instead
  of driving the macOS file picker with computer use.
tags:
  - agent-center
  - browser
  - agents
media:
  - path: 01 - Upload a file in the Browser panel.mp4
    alt: A demo storefront project in Agent Center with a fictional Northfield Goods
      upload page. An agent opens the page in the Browser panel and attaches a
      fictional linen-shirt-demo.mp4 clip through the Choose video file button
      without opening the macOS file picker.
schedule:
  - destination: portfolio
    scheduledAt: 2027-01-04T18:00:00.000Z
    timeZone: America/Toronto
  - destination: dev-to
    scheduledAt: 2027-01-04T18:00:00.000Z
    timeZone: America/Toronto
  - destination: x
    account: x:@jeremy_tenjo
    scheduledAt: 2027-01-04T18:00:00.000Z
    timeZone: America/Toronto
  - destination: bluesky
    account: bluesky:@jeremytenjo
    scheduledAt: 2027-01-04T18:00:00.000Z
    timeZone: America/Toronto
---
Having an agent click through the macOS file picker used to take six turns and break whenever the window was in the background.

![An agent attaching a demo clip directly in the Browser panel without opening the macOS file picker](01%20-%20Upload%20a%20file%20in%20the%20Browser%20panel.mp4)

Agents can now attach files directly in the Browser panel in one call, including hidden upload inputs behind a button.
