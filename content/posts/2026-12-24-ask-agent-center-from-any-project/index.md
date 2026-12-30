---
title: Agents can ask Agent Center what it can do
type: development-update
status: published
id: 3fa2ea38-427c-47e1-ac9a-e8b5d96cb8b1
schemaVersion: 1
createdAt: 2026-12-24T16:33:02.000Z
updatedAt: 2026-12-30T15:05:00.000Z
description: Agents in your projects can now ask Agent Center how its features
  work, and the answers come from its current code.
tags:
  - agent-center
  - agents
  - mcp
media:
  - path: 01 - Agents can ask Agent Center what it can do.mp4
    alt: A fictional storefront project in Agent Center. Asking an agent how to
      schedule a post invokes the Ask Agent Center MCP tool and returns an
      answer citing the source files it checked; switching to AI Providers >
      Defaults highlights the Ask Agent Center model and effort selectors.
publications:
  - destination: portfolio
    status: published
    publishedAt: 2026-12-30T14:56:00.000Z
    url: https://www.jeremytenjo.com/build-log/ask-agent-center-from-any-project
    verification: verified
  - destination: dev-to
    status: published
    publishedAt: 2026-12-30T15:00:00.000Z
    url: https://dev.to/jeremytenjo/agents-can-ask-agent-center-what-it-can-do-ai6
    verification: verified
  - destination: x
    status: published
    publishedAt: 2026-12-30T15:04:00.000Z
    url: https://x.com/jeremy_tenjo/status/2138290143865807347
    externalId: "2138290143865807347"
    verification: verified
  - destination: bluesky
    status: published
    publishedAt: 2026-12-30T21:25:32.141Z
    url: https://bsky.app/profile/jeremytenjo.bsky.social/post/3n5w47ymlnc24
    externalId: at://did:plc:iia7ndjz6ootndiafj5ojpxg/app.bsky.feed.post/3n5w47ymlnc24
    verification: verified
---
An agent working in one of your projects only knows what's in that project. When you ask it to set up a recipe, schedule a post or use HQ, it has to guess how Agent Center handles it.

![Asking a project agent how Agent Center schedules posts and checking the Ask Agent Center model setting under AI Providers](01%20-%20Agents%20can%20ask%20Agent%20Center%20what%20it%20can%20do.mp4)

Now every project conversation gets an "Ask Agent Center" tool over MCP. The agent asks a question, and a read-only agent reads the source of the Agent Center build you're running, along with your project's `agent-center.config.ts`, then answers and lists the source files it used. Because it reads the code, the answer stays current with your build instead of an out-of-date doc.

It covers Content Studio and publishing, recipes and schedules, HQ, the feature workflow, agent types and project config. It can read code but never change it.

You can pick which model answers, and how much effort it uses, under AI Providers &gt; Defaults &gt; Ask Agent Center model.
