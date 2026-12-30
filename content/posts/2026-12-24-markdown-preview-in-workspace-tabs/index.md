---
title: Preview Markdown files right in workspace tabs
type: development-update
status: scheduled
id: b2e5d931-7c0f-4e4b-8f23-8d6c3a9e5b02
schemaVersion: 1
createdAt: 2026-12-24T13:51:10.000Z
updatedAt: 2026-12-29T16:39:15.268Z
description: Right-click any Markdown tab in the workspace to switch between its
  rendered preview and source.
tags:
  - agent-center
  - workspace
  - markdown
schedule:
  - destination: portfolio
    scheduledAt: 2026-12-31T14:00:00.000Z
    timeZone: America/Toronto
  - destination: dev-to
    scheduledAt: 2026-12-31T14:00:00.000Z
    timeZone: America/Toronto
  - destination: x
    account: x:@jeremy_tenjo
    scheduledAt: 2026-12-31T14:00:00.000Z
    timeZone: America/Toronto
  - destination: bluesky
    account: bluesky:@jeremytenjo
    scheduledAt: 2026-12-31T14:00:00.000Z
    timeZone: America/Toronto
---

Reading raw Markdown in a code editor works until you just want to scan a doc cleanly without all the syntax noise.

Right-clicking any `.md`, `.markdown`, or `.mdx` tab in the workspace now puts "Show preview" at the top of the menu, and "Show source" when you want to switch back. While previewing, the tab shows an eye icon so you can tell which mode it's in at a glance.

The preview renders the saved file without its front matter and refreshes if an agent or editor updates it on disk. If you have unsaved edits in the editor, a notice at the top tells you you're looking at the saved version.
