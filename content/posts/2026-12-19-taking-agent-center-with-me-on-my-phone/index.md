---
title: Taking Agent Center with me on my phone
type: development-update
status: draft
id: 9cc455f6-9043-4ab7-8873-12876f3cfb35
schemaVersion: 1
createdAt: 2026-12-19T02:16:37.320Z
updatedAt: 2026-12-19T23:58:00.000Z
description: Upgraded the paired phone app with cleaner tab navigation, email threads with Personal Assistant handoff, swipe-to-settle chats, and foreground push suppression.
tags:
  - agent-center
  - mobile
  - pwa
  - email
media:
  - path: agent-center-phone-demo.mp4
    alt: Demo of Agent Center on a phone, showing project navigation, an email thread handed to the assistant, swipe to settle and Undo, and foreground-aware notifications.
---

When you step away from your desk while agents are running, you still want a fast way to check in without pulling out your laptop. I upgraded Agent Center's paired phone app so you can triage agent chats and email from your phone.

The bottom tab bar jumps between Projects, Assistant, Email, and Settings, and inside a project you can switch between Chat, Features, and HQ.

Opening an email thread lets you read the full conversation, reply inline, star, or archive. Tap the floating button in the bottom right and it opens a Personal Assistant chat tied to that thread.

In both project chats and Personal Assistant, you can swipe a conversation left or right to settle it out of your inbox, with an Undo toast at the bottom if you swipe by mistake.

Your phone also sends a foreground presence heartbeat while the app is open, so the desktop gateway skips push notifications on a screen you're already looking at.

![Agent Center phone demo](agent-center-phone-demo.mp4)
