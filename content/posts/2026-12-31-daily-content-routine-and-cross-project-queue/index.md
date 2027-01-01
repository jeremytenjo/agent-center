---
title: Daily content routines that stay out of each other's way
type: development-update
status: scheduled
id: 2d9f5c3b-0a42-4e8d-9f63-4b8c0d2e3f02
schemaVersion: 1
createdAt: 2027-01-01T12:30:00.000Z
updatedAt: 2027-01-01T12:39:14.479Z
description: Projects now draft daily posts at 23:30 into three posting slots,
  stagger sends across projects, and let you toggle the routine from your phone.
tags:
  - agent-center
  - content-studio
  - scheduling
media:
  - path: 01 - Configure the daily content routine.mp4
    alt: A demo storefront project in Agent Center with fictional Content Studio
      scheduling settings. Toggling Daily automation on with the default 11:30
      PM draft time and three daily posting slots (09:00 AM, 01:00 PM, 06:00
      PM), then saving the routine.
schedule:
  - destination: portfolio
    scheduledAt: 2027-01-04T23:00:00.000Z
    timeZone: America/Toronto
  - destination: dev-to
    scheduledAt: 2027-01-04T23:00:00.000Z
    timeZone: America/Toronto
  - destination: x
    account: x:@jeremy_tenjo
    scheduledAt: 2027-01-04T23:00:00.000Z
    timeZone: America/Toronto
  - destination: bluesky
    account: bluesky:@jeremytenjo
    scheduledAt: 2027-01-04T23:00:00.000Z
    timeZone: America/Toronto
---
Running a daily content routine across multiple repos gets messy fast when drafts and browser publishes collide.

![Enabling the daily content routine in Content Studio Settings with a 23:30 draft time and three daily posting slots](01%20-%20Configure%20the%20daily%20content%20routine.mp4)

Nightly runs now queue one project at a time at 23:30, stagger slots 15 minutes apart, serialize publishes, and can be toggled from your phone.
