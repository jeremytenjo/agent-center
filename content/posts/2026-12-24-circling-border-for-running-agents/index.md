---
title: A circling border for running agents
type: development-update
status: published
id: 7a1d4e86-2b5e-4d90-9e78-d21b8f4d0a07
schemaVersion: 1
createdAt: 2026-12-24T14:53:28.000Z
updatedAt: 2026-12-30T15:11:00.000Z
description: Running agent cards in the sidebar now show a bright arc circling
  their border so active work stands out at a glance.
tags:
  - agent-center
  - agents
  - ui
media:
  - path: running-agent-border.mp4
    alt: A demo project with fictional conversations in Agent Center's Agents
      sidebar. Starting a new agent and returning to the sidebar shows a bright
      white arc circling the running card's border until the turn finishes.
publications:
  - destination: portfolio
    status: published
    publishedAt: 2026-12-30T14:17:00.000Z
    url: https://www.jeremytenjo.com/build-log/circling-border-for-running-agents
    verification: verified
  - destination: dev-to
    status: published
    publishedAt: 2026-12-30T15:11:00.000Z
    url: https://dev.to/jeremytenjo/a-circling-border-for-running-agents-481d
    verification: verified
  - destination: x
    status: published
    publishedAt: 2026-12-30T14:18:00.000Z
    url: https://x.com/jeremy_tenjo/status/2138278648222241126
    externalId: "2138278648222241126"
    verification: verified
  - destination: bluesky
    status: published
    publishedAt: 2026-12-30T21:28:22.041Z
    url: https://bsky.app/profile/jeremytenjo.bsky.social/post/3n5w4f2m2qc24
    externalId: at://did:plc:iia7ndjz6ootndiafj5ojpxg/app.bsky.feed.post/3n5w4f2m2qc24
    verification: verified
---

When you have a handful of conversations open in the Agents sidebar, a tiny spinner is easy to miss.

![A running agent card in the Agents sidebar with a circling border](running-agent-border.mp4)

Any agent that's actively working now gets a faint outline with a bright arc circling the edge of its card, completing a loop every three seconds. You can tell which agents are still running at a glance without adding extra text or noisy badges to the row.

If you have reduced motion turned on, the arc stays off and the card keeps the quiet outline instead.
