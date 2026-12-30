---
title: Keeping replies when agents fail
type: 'development-update'
status: 'published'
id: 'bc81fa3d-fc2a-4af5-8704-547836522ba6'
schemaVersion: 1
createdAt: '2026-12-20T21:20:48.548Z'
updatedAt: 2026-12-22T19:04:26.787Z
description: 'Agent Center keeps the text an agent already wrote when its turn
  ends in an error.'
tags:
  - agent-center
  - agents
  - reliability
media:
  - path: keep-the-reply.mp4
    alt: 'An agent conversation in Agent Center with fictional data. The agent
      writes part of a reply before its turn fails, and the partial reply is
      still there after leaving the conversation and coming back.'
publications:
  - destination: portfolio
    status: published
    publishedAt: 2026-12-23T22:05:00.000Z
    url: https://www.jeremytenjo.com/build-log/keeping-replies-when-agents-fail
    verification: verified
  - destination: x
    accountId: 7061baeb-e02b-4231-aa2e-1d1ad181a987
    status: published
    scheduledAt: 2026-12-23T14:00:00.000Z
    publishedAt: 2026-12-23T22:20:00.000Z
    url: https://x.com/jeremy_tenjo/status/2135863073369891096
    externalId: '2135863073369891096'
    verification: verified
  - destination: dev-to
    status: published
    publishedAt: 2026-12-25T18:52:37.000Z
    url: https://dev.to/jeremytenjo/keeping-replies-when-agents-fail-24m6
    externalId: "5370728"
    verification: verified
  - destination: bluesky
    status: published
    publishedAt: 2026-12-30T21:20:10.140Z
    url: https://bsky.app/profile/jeremytenjo.bsky.social/post/3n5w3wfn7yc24
    externalId: at://did:plc:iia7ndjz6ootndiafj5ojpxg/app.bsky.feed.post/3n5w3wfn7yc24
    verification: verified
---

You watch an agent write something useful, then the provider errors out and the whole reply disappears. That used to happen in Agent Center. Now the text survives.

![A failed turn that keeps its reply](keep-the-reply.mp4)

When a turn ends in an error, the conversation saves whatever the agent had already written and shows the error after it. Repeated chunks are dropped, so you get the reply once, not stuttered.

The turn still shows as failed. You just keep what was already written, in regular conversations and feature-agent runs alike.
