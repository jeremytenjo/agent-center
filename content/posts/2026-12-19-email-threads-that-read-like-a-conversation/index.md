---
title: Email threads as conversations
type: development-update
status: published
id: 1a8b0b56-2736-4290-95ba-f3bdfa07fb74
schemaVersion: 1
createdAt: 2026-12-19T02:16:37.257Z
updatedAt: 2026-12-28T23:38:23.198Z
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
  - destination: portfolio
    status: published
    publishedAt: 2026-12-25T14:44:00.000Z
    url: https://www.jeremytenjo.com/build-log/email-threads-as-conversations
    verification: verified
  - destination: x
    accountId: 7061baeb-e02b-4231-aa2e-1d1ad181a987
    status: published
    scheduledAt: 2026-12-29T14:00:00.000Z
    publishedAt: 2026-12-25T15:04:00.000Z
    url: https://x.com/jeremy_tenjo/status/2136478799776653496
    externalId: "2136478799776653496"
    verification: verified
  - destination: dev-to
    status: published
    publishedAt: 2026-12-25T18:55:05.000Z
    url: https://dev.to/jeremytenjo/email-threads-as-conversations-fnn
    externalId: "5370748"
    verification: verified
  - destination: bluesky
    status: published
    publishedAt: 2026-12-30T21:05:40.650Z
    url: https://bsky.app/profile/jeremytenjo.bsky.social/post/3n5w34ickok24
    externalId: at://did:plc:iia7ndjz6ootndiafj5ojpxg/app.bsky.feed.post/3n5w34ickok24
    verification: verified
---
Long email threads usually bury the actual reply under ten layers of quoted history and repeated headers. I redesigned Agent Center's desktop email thread view so back-and-forth threads read like a text conversation instead.

![Email thread conversation demo](email-threads-conversation-demo.mp4)

Your own messages sit on the right in blue bubbles, and incoming replies sit on the left with sender initials. Consecutive messages from the same person group together with centered time dividers whenever there is an hour-long gap, and hovering a bubble lets you click its timestamp to expand the `From`, `To`, and `Cc` headers.

Plain-text replies collapse trailing quoted history (`On ... wrote:`, forwarded blocks, and `>` lines) behind a "Show quoted text" pill. You get the actual reply first without scrolling past repeated thread history.

At the bottom, a pinned reply bar is always ready. Press `r` to focus it, `Enter` to send, or `Shift+Enter` for a new line.
