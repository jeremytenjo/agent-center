---
title: Require a video before scheduling or publishing a post
type: development-update
status: scheduled
id: 5a2c8f6e-3d75-4b1a-c296-7e1f3a5b6c05
schemaVersion: 1
createdAt: 2027-01-01T12:30:00.000Z
updatedAt: 2027-01-01T12:39:15.158Z
description: Content Studio now blocks text-only posts from being scheduled or
  published until a video is attached.
tags:
  - agent-center
  - content-studio
  - publishing
media:
  - path: 01 - Block scheduling a post without a video.mp4
    alt: A demo storefront project in Agent Center with a fictional text-only draft
      post scheduled for Portfolio and Twitter (X). Content Studio's Planned
      schedule blocks both sends with the message Add a video to this post
      before scheduling or publishing it.
schedule:
  - destination: portfolio
    scheduledAt: 2027-01-06T18:00:00.000Z
    timeZone: America/Toronto
  - destination: dev-to
    scheduledAt: 2027-01-06T18:00:00.000Z
    timeZone: America/Toronto
  - destination: x
    account: x:@jeremy_tenjo
    scheduledAt: 2027-01-06T18:00:00.000Z
    timeZone: America/Toronto
  - destination: bluesky
    account: bluesky:@jeremytenjo
    scheduledAt: 2027-01-06T18:00:00.000Z
    timeZone: America/Toronto
---
It's too easy for an automated run to push out a text-only post when a demo clip hasn't been recorded yet.

![Viewing a scheduled post without a video blocked in Content Studio's Planned schedule](01%20-%20Block%20scheduling%20a%20post%20without%20a%20video.mp4)

Planned sends, publishing previews, and scheduled publishes now refuse any post without a video, so nothing goes out half-finished.
