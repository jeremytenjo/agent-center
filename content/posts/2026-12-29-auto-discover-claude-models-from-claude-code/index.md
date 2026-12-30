---
title: Auto-discover Claude models from Claude Code
type: development-update
status: scheduled
id: ae6e642e-7352-423a-9ed7-16afca9006e9
schemaVersion: 1
createdAt: 2026-12-29T23:48:00.000Z
updatedAt: 2026-12-30T00:28:35.199Z
description: Add model now queries the Claude Code CLI for the models available
  to your signed-in account instead of using a hard-coded list.
tags:
  - agent-center
  - models
  - claude
media:
  - path: 01 - Discover Claude models from Claude Code.mp4
    alt: Agent Center AI Providers settings with fictional account details. Clicking
      Add model under Claude shows the models discovered from the Claude Code
      CLI and adds Claude Sonnet 4.6 to the configured list.
schedule:
  - destination: portfolio
    scheduledAt: 2027-01-05T14:00:00.000Z
    timeZone: America/Toronto
  - destination: dev-to
    scheduledAt: 2027-01-05T14:00:00.000Z
    timeZone: America/Toronto
  - destination: x
    account: x:@jeremy_tenjo
    scheduledAt: 2027-01-05T14:00:00.000Z
    timeZone: America/Toronto
  - destination: bluesky
    account: bluesky:@jeremytenjo
    scheduledAt: 2027-01-05T14:00:00.000Z
    timeZone: America/Toronto
---
Hard-coding Claude models goes stale every time a new one ships.

![Opening Add model under Claude to pick from models discovered through the Claude Code CLI](01%20-%20Discover%20Claude%20models%20from%20Claude%20Code.mp4)

Add model now asks the Claude Code CLI which models your signed-in account can use, with no prompt and no saved session, matching Codex, DeepSeek, and Antigravity.
