---
title: Agents can ask Agent Center what it can do
type: development-update
status: draft
id: 3fa2ea38-427c-47e1-ac9a-e8b5d96cb8b1
schemaVersion: 1
createdAt: 2026-12-24T16:33:02.000Z
updatedAt: 2026-12-26T23:26:32.596Z
description: Agents in your projects can now ask Agent Center how its features
  work, and the answers come from its current code.
tags:
  - agent-center
  - agents
  - mcp
---
An agent working in one of your projects only knows what's in that project. When you ask it to set up a recipe, schedule a post or use HQ, it has to guess how Agent Center handles it.

Now every project conversation gets an "Ask Agent Center" tool over MCP. The agent asks a question, and a read-only agent reads the source of the Agent Center build you're running, along with your project's `agent-center.config.ts`, then answers and lists the source files it used. Because it reads the code, the answer stays current with your build instead of an out-of-date doc.

It covers Content Studio and publishing, recipes and schedules, HQ, the feature workflow, agent types and project config. It can read code but never change it.

You can pick which model answers, and how much effort it uses, under AI Providers &gt; Defaults &gt; Ask Agent Center model.