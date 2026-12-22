---
title: Email threads as conversations
type: development-update
status: scheduled
id: 1a8b0b56-2736-4290-95ba-f3bdfa07fb74
schemaVersion: 1
createdAt: 2026-12-19T02:16:37.257Z
updatedAt: 2026-12-22T19:04:26.776Z
description: Redesigned Agent Center's desktop email thread view with chat
  bubbles, collapsible quoted replies, and a pinned reply bar.
tags:
  - agent-center
  - email
  - ux
media:
  - path: email-threads-conversation-demo.mp4
    alt: Fictional email thread showing conversation bubbles, expanded quoted text,
      and the reply composer.
publications:
  - destination: x
    accountId: 7061baeb-e02b-4231-aa2e-1d1ad181a987
    status: scheduled
    scheduledAt: 2026-12-29T14:00:00.000Z
---
Long email threads usually bury the actual reply under ten layers of quoted history and repeated headers. I redesigned Agent Center's desktop email thread view so back-and-forth threads read like a text conversation instead.

![Email thread conversation demo](email-threads-conversation-demo.mp4)

Your own messages sit on the right in blue bubbles, and incoming replies sit on the left with sender initials. Consecutive messages from the same person group together with centered time dividers whenever there is an hour-long gap, and hovering a bubble lets you click its timestamp to expand the `From`, `To`, and `Cc` headers.

Plain-text replies collapse trailing quoted history (`On ... wrote:`, forwarded blocks, and `>` lines) behind a "Show quoted text" pill. You get the actual reply first without scrolling past repeated thread history.

At the bottom, a pinned reply bar is always ready. Press `r` to focus it, `Enter` to send, or `Shift+Enter` for a new line.