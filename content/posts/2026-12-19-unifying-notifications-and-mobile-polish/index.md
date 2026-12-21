---
title: Better alerts on Mac and phone
type: development-update
status: draft
id: de6103bc-9dc6-44d3-952f-72ebcceca112
schemaVersion: 1
createdAt: 2026-12-19T23:30:00.000Z
updatedAt: 2026-12-21T02:00:00.000Z
description: Standardized desktop and phone notifications with read state and Mac presence checks, plus visualViewport chat pinning, matched skeletons, and clearer offline retry states.
tags:
  - agent-center
  - pwa
  - mobile
  - notifications
media:
  - path: notification-actions.mp4
    alt: 'Opening an email notification marks it read, then Read all clears the unread count and Archive all asks for confirmation. The account, emails and project are fictional.'
---

A companion phone PWA only gets used if it doesn't fight you on the small stuff — keyboards pushing inputs off-screen, stale badges, or Safari dumping raw `"Load failed"` errors when you walk out of Wi-Fi range.

![Opening, reading and archiving notifications](notification-actions.mp4)

Today I standardized notifications across Agent Center on Mac and the phone PWA, and fixed a batch of those mobile paper cuts.

Notifications now share one model across desktop and phone. Entries track a `readAt` timestamp so badges count actual unread items instead of everything still sitting in your inbox, opening a notification marks it read, **Read all** clears the unread count without archiving, and **Archive all** asks for confirmation first. The host also checks whether you're actively at your Mac (`isPersonAtMac`) when deciding how to deliver alerts.

On the phone side:

- Chat now pins to `visualViewport` while the on-screen keyboard is open, so the composer stays put instead of getting pushed around.
- Project lists show each project's real logo (served from `/gateway/projects/<id>/logo`), falling back to a folder icon when there isn't one.
- Loading skeletons now match the loaded layout across desktop and phone so views don't jump when data arrives.
- Network errors explain what happened (offline, unreachable, timeout, or server error), tuck the raw error under **Details**, show retry progress, and automatically retry when your phone comes back online.
- Settling a conversation removes it optimistically and rolls back cleanly if the request fails.
