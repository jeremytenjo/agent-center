---
title: One Agents sidebar across Agent Center
type: development-update
status: published
id: a32871da-cc55-443f-8653-f5cf410df0bb
schemaVersion: 1
createdAt: 2026-12-19T02:16:37.289Z
updatedAt: 2026-12-29T17:53:56.302Z
description: Keeping the Agents sidebar and top navigation mounted across
  Projects, Personal Assistant, Email, and Settings.
tags:
  - agent-center
  - navigation
  - ui
  - agents-sidebar
media:
  - path: one-agents-sidebar.mp4
    alt: A synthetic Personal Assistant conversation stays open as Agent Center
      switches from Projects to Email and Settings, then the Agents rail
      collapses and reopens.
publications:
  - destination: portfolio
    status: published
    publishedAt: 2026-12-25T14:47:00.000Z
    url: https://www.jeremytenjo.com/build-log/one-agents-sidebar-across-agent-center
    verification: verified
  - destination: x
    accountId: 7061baeb-e02b-4231-aa2e-1d1ad181a987
    status: published
    scheduledAt: 2026-12-30T14:00:00.000Z
    publishedAt: 2026-12-25T15:08:00.000Z
    url: https://x.com/jeremy_tenjo/status/2136479820506640400
    externalId: "2136479820506640400"
    verification: verified
  - destination: dev-to
    status: published
    publishedAt: 2026-12-25T18:56:52.000Z
    url: https://dev.to/jeremytenjo/one-agents-sidebar-across-agent-center-1hge
    externalId: "5370763"
    verification: verified
  - destination: bluesky
    status: published
    publishedAt: 2026-12-30T21:08:19.342Z
    url: https://bsky.app/profile/jeremytenjo.bsky.social/post/3n5w3b7vzqs24
    externalId: at://did:plc:iia7ndjz6ootndiafj5ojpxg/app.bsky.feed.post/3n5w3b7vzqs24
    verification: verified
---

Switching tabs shouldn't kick you out of an active agent conversation. So the top nav and the Agents sidebar now stay put across all of Agent Center's global pages: Projects, Personal Assistant, Email, and Settings.

![The Agents sidebar stays open across Agent Center pages](one-agents-sidebar.mp4)

Before this, Projects and Settings had no sidebar at all, while Personal Assistant and Email each mounted their own copy. Switching pages tore down the rail and dropped whatever thread you had open.

Now the header and the Agents rail stay in place and only the main page changes. You can leave a Personal Assistant chat open, click over to Projects, Email, or Settings, and your conversation stays right where you left it — same open thread, same width.

The title-bar toggle works on every global page now, too, so you can collapse the rail when you want more room and bring it back when you need it. Individual project windows still keep their own project-scoped sidebar.
