---
title: Better alerts on Mac and phone
type: development-update
status: published
id: de6103bc-9dc6-44d3-952f-72ebcceca112
schemaVersion: 1
createdAt: 2026-12-19T23:30:00.000Z
updatedAt: 2026-12-29T22:00:04.353Z
description: One notification inbox on Mac and phone, with unread email, read
  state that badges actually respect, and no pings while you're already using
  it.
tags:
  - agent-center
  - notifications
  - email
  - pwa
media:
  - path: notification-actions.mp4
    alt: Opening an email notification marks it read, then Read all clears the
      unread count and Archive all asks for confirmation. The account, emails
      and project are fictional.
publications:
  - destination: portfolio
    status: published
    publishedAt: 2026-12-25T14:46:00.000Z
    url: https://www.jeremytenjo.com/build-log/better-alerts-on-mac-and-phone
    verification: verified
  - destination: x
    accountId: 7061baeb-e02b-4231-aa2e-1d1ad181a987
    status: published
    scheduledAt: 2026-12-29T22:00:00.000Z
    publishedAt: 2026-12-25T15:07:00.000Z
    url: https://x.com/jeremy_tenjo/status/2136479452997492887
    externalId: "2136479452997492887"
    verification: verified
  - destination: dev-to
    status: published
    publishedAt: 2026-12-25T18:56:05.000Z
    url: https://dev.to/jeremytenjo/better-alerts-on-mac-and-phone-4pc1
    externalId: "5370756"
    verification: verified
  - destination: bluesky
    status: published
    publishedAt: 2026-12-30T21:14:45.043Z
    url: https://bsky.app/profile/jeremytenjo.bsky.social/post/3n5w3mppmpc24
    externalId: at://did:plc:iia7ndjz6ootndiafj5ojpxg/app.bsky.feed.post/3n5w3mppmpc24
    verification: verified
---

A notification badge is useless when it counts everything you haven't archived. So I rebuilt how alerts work in Agent Center, on the Mac and on the phone.

![Opening, reading and archiving notifications](notification-actions.mp4)

Mac and phone now share one notification inbox. Agent activity, merge reviews and unread email from your connected accounts all land in the same bell. Click an email alert and the thread opens in Email, and the alert archives itself once you've read the thread.

Each alert also knows whether you've read it. The badge counts unread alerts only, opening one marks it read, **Read all** clears the count without archiving anything, and **Archive all** asks before it clears the list.

And when you're already working in Agent Center on your Mac, it skips the Mac banner and the phone push. You're looking at it anyway.
