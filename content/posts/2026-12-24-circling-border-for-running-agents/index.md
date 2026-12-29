---
title: A circling border for running agents
type: development-update
status: scheduled
id: 7a1d4e86-2b5e-4d90-9e78-d21b8f4d0a07
schemaVersion: 1
createdAt: 2026-12-24T14:53:28.000Z
updatedAt: 2026-12-29T16:39:15.181Z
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
schedule:
  - destination: portfolio
    scheduledAt: 2026-12-30T14:00:00.000Z
    timeZone: America/Toronto
  - destination: dev-to
    scheduledAt: 2026-12-30T14:00:00.000Z
    timeZone: America/Toronto
  - destination: x
    account: x:@jeremy_tenjo
    scheduledAt: 2026-12-30T14:00:00.000Z
    timeZone: America/Toronto
---

When you have a handful of conversations open in the Agents sidebar, a tiny spinner is easy to miss.

![A running agent card in the Agents sidebar with a circling border](running-agent-border.mp4)

Any agent that's actively working now gets a faint outline with a bright arc circling the edge of its card, completing a loop every three seconds. You can tell which agents are still running at a glance without adding extra text or noisy badges to the row.

If you have reduced motion turned on, the arc stays off and the card keeps the quiet outline instead.
