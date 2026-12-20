---
title: One Agents sidebar across Agent Center
type: development-update
status: draft
id: a32871da-cc55-443f-8653-f5cf410df0bb
schemaVersion: 1
createdAt: 2026-12-19T02:16:37.289Z
updatedAt: 2026-12-19T23:58:00.000Z
description: Keeping the Agents sidebar and top navigation mounted across Projects, Personal Assistant, Email, and Settings.
tags:
  - agent-center
  - navigation
  - ui
  - agents-sidebar
media:
  - path: one-agents-sidebar.mp4
    alt: A synthetic Personal Assistant conversation stays open as Agent Center switches from Projects to Email and Settings, then the Agents rail collapses and reopens.
---

Switching tabs shouldn't kick you out of an active agent conversation. I unified the top nav and left Agents sidebar across all of Agent Center's global pages: Projects, Personal Assistant, Email, and Settings.

Before this, Projects and Settings had no sidebar at all, while Personal Assistant and Email each mounted their own copy. Switching pages tore down the rail and dropped whatever thread you had open.

Now one shared shell keeps the pill-tab header and the resizable Agents rail mounted while only the main pane swaps. You can leave a Personal Assistant chat open, click over to Projects, Email, or Settings, and your conversation stays right where you left it — same open thread, same width.

The title-bar toggle works on every global page now, too, so you can collapse the rail when you want more room and bring it back when you need it. Individual project windows still keep their own project-scoped sidebar.

![The Agents sidebar stays open across Agent Center pages](one-agents-sidebar.mp4)
