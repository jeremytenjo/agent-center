---
title: A scroll progress ring on the jump-to-bottom button
type: development-update
status: scheduled
id: ee795556-28b6-45f7-891d-4c3a3fb11aeb
schemaVersion: 1
createdAt: 2026-12-28T23:45:00.000Z
updatedAt: 2026-12-29T16:39:15.491Z
description: The scroll-to-bottom button in agent chat now fills its border
  clockwise as you near the latest message.
tags:
  - agent-center
  - chat
  - ui
media:
  - path: 01 - Track scroll depth on jump-to-bottom.mp4
    alt: A demo storefront project in Agent Center with a fictional long agent
      conversation. Scrolling up reveals the jump-to-bottom button whose border
      fills clockwise as you scroll down, and clicking it jumps straight to the
      latest message.
schedule:
  - destination: portfolio
    scheduledAt: 2027-01-03T14:00:00.000Z
    timeZone: America/Toronto
  - destination: dev-to
    scheduledAt: 2027-01-03T14:00:00.000Z
    timeZone: America/Toronto
  - destination: x
    account: x:@jeremy_tenjo
    scheduledAt: 2027-01-03T14:00:00.000Z
    timeZone: America/Toronto
  - destination: bluesky
    account: bluesky:@jeremytenjo
    scheduledAt: 2027-01-03T14:00:00.000Z
    timeZone: America/Toronto
---
Scroll up in a long agent thread and it's hard to tell how far back you are.

![The jump-to-bottom button filling its border ring clockwise as you scroll down an agent thread](01%20-%20Track%20scroll%20depth%20on%20jump-to-bottom.mp4)

The jump-to-bottom button now fills its border clockwise as you scroll down the conversation, from empty at the top to a full ring at the latest message.
