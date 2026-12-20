---
title: Cascading Project Wheels
type: development-update
status: draft
id: dba8a7f4-f246-4191-a149-53a9f21d298e
schemaVersion: 1
createdAt: 2026-12-19T23:30:00.000Z
updatedAt: 2026-12-19T23:56:13.946Z
description: Hovering "More projects" on the Project Wheel now spawns another
  radial wheel beside it, with edge-avoidance and full keyboard traversal.
tags:
  - agent-center
  - macos
  - project-wheel
  - ux
---

A radial switcher feels fast until you have more projects than wedges.

In Agent Center's Project Wheel, hover the **More projects** wedge and a second wheel opens right beside the first, positioned in the direction that wedge points. If you have even more projects, that wheel's own **More projects** wedge chains into a third.

Every wheel you open stays visible until you pick a project or dismiss the overlay. Move your pointer over any open wheel to shift selection to it, or use `Tab` and the arrow keys to step cleanly across every open wheel in sequence.

When a wedge points too close to the edge of your screen, the new wheel automatically turns toward the nearest open direction that keeps it clear of the screen edge and the other wheels. **Add project** stays anchored on the first wheel's center hub.
