---
title: Preview Markdown files right in workspace tabs
type: development-update
status: published
id: b2e5d931-7c0f-4e4b-8f23-8d6c3a9e5b02
schemaVersion: 1
createdAt: 2026-12-24T13:51:10.000Z
updatedAt: 2026-12-31T15:31:00.000Z
description: Right-click any Markdown tab in the workspace to switch between its
  rendered preview and source.
tags:
  - agent-center
  - workspace
  - markdown
media:
  - path: 01 - Preview Markdown files in workspace tabs.mp4
    alt: A fictional storefront project in Agent Center with a release-notes.md file open in a workspace tab. Right-clicking the tab and choosing Show preview renders the Markdown without front matter and shows an eye icon on the tab; switching back to source, typing an unsaved line, and opening the preview again displays the saved-file notice at the top.
publications:
  - destination: portfolio
    status: published
    publishedAt: 2026-12-31T15:26:05.000Z
    url: https://www.jeremytenjo.com/build-log/markdown-preview-in-workspace-tabs
    verification: verified
  - destination: x
    status: published
    publishedAt: 2026-12-31T15:28:00.000Z
    url: https://x.com/jeremy_tenjo/status/2138658861544579355
    externalId: "2138658861544579355"
    verification: verified
  - destination: bluesky
    status: published
    publishedAt: 2026-12-31T15:30:00.000Z
    url: https://bsky.app/profile/jeremytenjo.bsky.social/post/3n5xyvu5z7227
    externalId: "3n5xyvu5z7227"
    verification: verified
  - destination: dev-to
    status: published
    publishedAt: 2026-12-31T15:31:00.000Z
    url: https://dev.to/jeremytenjo/preview-markdown-files-right-in-workspace-tabs-14j9
    verification: verified
---

Reading raw Markdown in a code editor works until you just want to scan a doc cleanly without all the syntax noise.

![Right-clicking a Markdown tab in the workspace to switch between its rendered preview and source](01%20-%20Preview%20Markdown%20files%20in%20workspace%20tabs.mp4)

Right-clicking any `.md`, `.markdown`, or `.mdx` tab in the workspace now puts "Show preview" at the top of the menu, and "Show source" when you want to switch back. While previewing, the tab shows an eye icon so you can tell which mode it's in at a glance.

The preview renders the saved file without its front matter and refreshes if an agent or editor updates it on disk. If you have unsaved edits in the editor, a notice at the top tells you you're looking at the saved version.
