---
title: A Gmail-backed Drafts tab in the email client
type: development-update
status: scheduled
id: 44e4a026-5831-47c4-9eb7-e4e6806bfeaf
schemaVersion: 1
createdAt: 2026-12-29T23:48:00.000Z
updatedAt: 2026-12-30T00:28:35.163Z
description: Replaced the Starred tab with a Drafts tab backed by Gmail drafts
  so saved drafts sync, reopen in the composer, and clear out on send.
tags:
  - agent-center
  - email
  - gmail
media:
  - path: 01 - Save and reopen drafts in the Drafts tab.mp4
    alt: A fictional email inbox for Sam Rivera in Agent Center. Writing a new email
      and clicking Save draft stores it and clears the composer; switching to
      the Drafts tab lists the draft and clicking it reopens it in the composer.
schedule:
  - destination: portfolio
    scheduledAt: 2027-01-04T14:00:00.000Z
    timeZone: America/Toronto
  - destination: dev-to
    scheduledAt: 2027-01-04T14:00:00.000Z
    timeZone: America/Toronto
  - destination: x
    account: x:@jeremy_tenjo
    scheduledAt: 2027-01-04T14:00:00.000Z
    timeZone: America/Toronto
  - destination: bluesky
    account: bluesky:@jeremytenjo
    scheduledAt: 2027-01-04T14:00:00.000Z
    timeZone: America/Toronto
---
Starred threads already pin to the top of the inbox, so the Starred tab is now Drafts, backed by Gmail drafts.

![Saving an email draft, opening the Drafts tab, and reopening the saved draft in the composer](01%20-%20Save%20and%20reopen%20drafts%20in%20the%20Drafts%20tab.mp4)

Save draft stores your message in Gmail and clears the composer. Opening it from Drafts edits that draft and removes it on send.
