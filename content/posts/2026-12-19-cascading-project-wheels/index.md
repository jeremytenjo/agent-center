---
title: Cascading project wheels
type: development-update
status: published
id: dba8a7f4-f246-4191-a149-53a9f21d298e
schemaVersion: 1
createdAt: 2026-12-19T23:30:00.000Z
updatedAt: 2026-12-22T18:05:02.000Z
description: Hovering "More projects" on the Project Wheel now opens another
  wheel beside it, kept clear of the screen edges and reachable by keyboard.
tags:
  - agent-center
  - macos
  - project-wheel
  - ux
media:
  - path: cascading-project-wheels.mp4
    alt: The Project Wheel over a macOS desktop with fictional projects. Hovering
      More projects opens a second wheel, then a third, and a project is picked
      from the last one.
publications:
  - destination: portfolio
    status: published
    publishedAt: 2026-12-22T18:05:02.000Z
    url: https://www.jeremytenjo.com/build-log/cascading-project-wheels
    verification: verified
  - destination: x
    status: published
    publishedAt: 2026-12-22T18:40:31.059Z
    url: https://x.com/jeremy_tenjo/status/2135445393228116365
    externalId: "2135445393228116365"
    verification: verified
  - destination: dev-to
    status: published
    publishedAt: 2026-12-25T18:51:41.000Z
    url: https://dev.to/jeremytenjo/cascading-project-wheels-41fh
    externalId: "5370722"
    verification: verified
  - destination: bluesky
    status: published
    publishedAt: 2026-12-30T21:04:12.841Z
    url: https://bsky.app/profile/jeremytenjo.bsky.social/post/3n5w2zuqs5224
    externalId: at://did:plc:iia7ndjz6ootndiafj5ojpxg/app.bsky.feed.post/3n5w2zuqs5224
    verification: verified
---

A radial switcher feels fast until you have more projects than wedges.

![More projects opening a second and third wheel](cascading-project-wheels.mp4)

In Agent Center's Project Wheel, hover the **More projects** wedge and a second wheel opens right beside the first, in the direction that wedge points. If you have even more projects, that wheel's own **More projects** wedge opens a third.

Every wheel stays open until you pick a project or dismiss them. Point at any open wheel to move the selection there, or use Tab and the arrow keys to step through all of them in order.

When a wedge points too close to the edge of your screen, the new wheel turns toward the nearest direction that keeps it clear of the edge and the other wheels. **Add project** stays in the center of the first wheel.
