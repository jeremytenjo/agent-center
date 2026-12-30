---
title: Schedule X posts through the Content Agent instead of the X API
type: development-update
status: scheduled
id: aa5185fb-dffe-45a8-882c-136f78c06aef
schemaVersion: 1
createdAt: 2026-12-29T23:48:00.000Z
updatedAt: 2026-12-30T00:28:35.049Z
description: Removed the X API integration from Content Studio; scheduled X
  posts now wake the Content Agent to post through your signed-in browser with
  computer use.
tags:
  - agent-center
  - content-studio
  - publishing
media:
  - path: 01 - Schedule X posts through the Content Agent.mp4
    alt: A demo storefront project in Agent Center with a fictional scheduled post
      and @storefront_dev account. Content Studio shows the planned Twitter (X)
      send ready on the Posts page and lists Twitter (X) alongside Portfolio
      under Scheduled agent publishes in the post inspector.
schedule:
  - destination: portfolio
    scheduledAt: 2027-01-01T14:00:00.000Z
    timeZone: America/Toronto
  - destination: dev-to
    scheduledAt: 2027-01-01T14:00:00.000Z
    timeZone: America/Toronto
  - destination: x
    account: x:@jeremy_tenjo
    scheduledAt: 2027-01-01T14:00:00.000Z
    timeZone: America/Toronto
  - destination: bluesky
    account: bluesky:@jeremytenjo
    scheduledAt: 2027-01-01T14:00:00.000Z
    timeZone: America/Toronto
---
Removed the X API integration from Content Studio.

![Viewing a scheduled Twitter (X) send routed through Scheduled agent publishes in Content Studio](01%20-%20Schedule%20X%20posts%20through%20the%20Content%20Agent.mp4)

Scheduled X posts now wake the Content Agent at publish time to post through your signed-in browser with computer use. Same repo schedule, no paid API keys to manage.
