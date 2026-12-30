---
title: Recent NPM scripts float to the top
type: development-update
status: scheduled
id: ce738702-ff27-4f05-9d69-9fdf2ebbdda4
schemaVersion: 1
createdAt: 2026-12-29T23:48:00.000Z
updatedAt: 2026-12-30T14:12:46.255Z
description: Recently run NPM scripts now sort to the top of the workspace list,
  and reattaching to a terminal clears stale running states.
tags:
  - agent-center
  - workspace
  - terminal
media:
  - path: 01 - Sort recent NPM scripts first.mp4
    alt: A demo storefront project in Agent Center with fictional NPM scripts.
      Opening the NPM scripts picker and running typecheck moves it to the top
      of the list, and running lint floats lint above typecheck.
schedule:
  - destination: portfolio
    scheduledAt: 2027-01-06T14:00:00.000Z
    timeZone: America/Toronto
  - destination: dev-to
    scheduledAt: 2027-01-06T14:00:00.000Z
    timeZone: America/Toronto
  - destination: x
    account: x:@jeremy_tenjo
    scheduledAt: 2027-01-06T14:00:00.000Z
    timeZone: America/Toronto
  - destination: bluesky
    account: bluesky:@jeremytenjo
    scheduledAt: 2027-01-06T14:00:00.000Z
    timeZone: America/Toronto
---
In a repo with dozens of NPM scripts, you shouldn't have to hunt for the two you run all day.

![Running typecheck and lint in the NPM scripts picker so recently run scripts float to the top](01%20-%20Sort%20recent%20NPM%20scripts%20first.mp4)

Scripts you ran recently now sort to the top of the workspace list, and reattaching to a terminal clears stale running states.
