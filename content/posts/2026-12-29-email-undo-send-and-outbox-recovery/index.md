---
title: Undo send and outbox recovery in the email client
type: development-update
status: scheduled
id: a57cab99-aa75-4ed6-82d0-6ffdc996b1da
schemaVersion: 1
createdAt: 2026-12-29T23:48:00.000Z
updatedAt: 2026-12-30T00:28:35.131Z
description: Outgoing emails now queue in a persistent outbox with a
  configurable 5 to 30 second undo window, swipeable top toast notices, and
  recovery across restarts.
tags:
  - agent-center
  - email
  - outbox
media:
  - path: 01 - Undo send from the email outbox toast.mp4
    alt: A fictional email inbox for Sam Rivera in Agent Center. Clicking Send
      queues the message in a top countdown toast with Undo and Send now
      actions, and clicking Undo cancels the send and reopens the full draft in
      the composer.
schedule:
  - destination: portfolio
    scheduledAt: 2027-01-03T14:00:00.000Z
    timeZone: America/Toronto
  - destination: dev-to
    scheduledAt: 2027-01-03T14:00:00.000Z
    timeZone: America/Toronto
  - destination: x
    account: x:@jeremy_tenjo
    scheduledAt: 2027-01-03T14:00:00.000Z
    timeZone: America/Toronto
  - destination: bluesky
    account: bluesky:@jeremytenjo
    scheduledAt: 2027-01-03T14:00:00.000Z
    timeZone: America/Toronto
---
Hitting Send and spotting a typo two seconds later is the worst.

![Sending an email into the countdown outbox toast and clicking Undo to reopen the draft in the composer](01%20-%20Undo%20send%20from%20the%20email%20outbox%20toast.mp4)

Email now holds sends for a configurable 5 to 30 second window in a swipeable top toast. Hit Undo to reopen the draft in the composer, and pending sends survive restarts.
