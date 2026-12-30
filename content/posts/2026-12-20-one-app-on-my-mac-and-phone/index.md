---
title: 'One app on my Mac and phone'
type: 'development-update'
status: 'published'
id: '43548952-bdaf-438e-bca3-87a59077164a'
schemaVersion: 1
createdAt: '2026-12-20T21:20:48.548Z'
updatedAt: 2026-12-22T19:04:26.787Z
description: 'The phone now runs the same Agent Center app as my Mac, in a
  one-screen-at-a-time layout.'
tags:
  - agent-center
  - mobile
  - architecture
media:
  - path: agent-center-phone-demo.mp4
    alt: Agent Center on a phone with fictional data, showing project navigation, an
      email thread handed to the assistant, and swiping a conversation to settle
      it.
publications:
  - destination: portfolio
    status: published
    publishedAt: 2026-12-23T22:05:00.000Z
    url: https://www.jeremytenjo.com/build-log/one-app-on-my-mac-and-phone
    verification: verified
  - destination: x
    accountId: 7061baeb-e02b-4231-aa2e-1d1ad181a987
    status: published
    scheduledAt: 2026-12-23T22:00:00.000Z
    publishedAt: 2026-12-23T22:22:00.000Z
    url: https://x.com/jeremy_tenjo/status/2135863396109304146
    externalId: '2135863396109304146'
    verification: verified
  - destination: dev-to
    status: published
    publishedAt: 2026-12-25T18:53:25.000Z
    url: https://dev.to/jeremytenjo/one-app-on-my-mac-and-phone-2i6o
    externalId: "5370732"
    verification: verified
  - destination: bluesky
    status: published
    publishedAt: 2026-12-30T21:21:31.151Z
    url: https://bsky.app/profile/jeremytenjo.bsky.social/post/3n5w3yswdn224
    externalId: at://did:plc:iia7ndjz6ootndiafj5ojpxg/app.bsky.feed.post/3n5w3yswdn224
    verification: verified
---

When agents are running and I step away from my desk, I want to check in from my phone without it feeling like a second, worse app. So the phone now runs the same Agent Center app as my Mac.

![Agent Center on my phone](agent-center-phone-demo.mp4)

The phone layout shows one screen at a time, with Projects, Assistant, Email and Settings in a bottom bar. Inside a project you switch between Chat, Features and HQ.

Open an email thread to read it, reply, star or archive, or hand it to the Personal Assistant with the button in the corner. Swipe a chat left or right to settle it, with an Undo if you swiped by mistake. And if the app is already open on your phone, you don't get a push notification for what you're looking at.

Before this, the phone had its own screens. Now the inbox and chats are the same pages and components as desktop, with phone touches like swiping added around them, so a fix on one shows up on both.

That costs me some freedom to design each version on its own, but there are far fewer places to fix the same bug.
