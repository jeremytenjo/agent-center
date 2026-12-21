---
title: A cleaner phone email inbox
type: development-update
status: draft
id: 4505d5d0-214b-4981-b1ae-fadc46992dd6
schemaVersion: 1
createdAt: 2026-12-19T02:16:37.118Z
updatedAt: 2026-12-19T23:58:00.000Z
description: Moved account switching and manual refresh into a single header menu in the phone PWA Email tab.
tags:
  - agent-center
  - pwa
  - email
  - mobile
media:
  - path: cleaner-phone-email-inbox.mp4
    alt: Agent Center's phone inbox with fictional accounts, showing the account menu and opening a thread.
---

On a phone screen, inline toolbars eat up your inbox before you even see the first message. I cleaned up the Email tab in Agent Center's phone PWA so your threads start right under the header.

Account switching and manual refresh used to sit inline above the list. Now both live inside a single `...` menu in the top-right of the header, while the active account's email address sits right under the `Email` title so you always know which inbox you're in.

Tap the menu to pick between connected Gmail accounts from a checked radio list, or hit Refresh to reload both accounts and threads. Switching accounts keeps the current list visible until the new threads load and remembers your selection for the session.

Every menu row is sized for thumb taps, and clearing those controls out of the page body gives your conversation list more room on a phone screen.

![Phone inbox account switching and refresh](cleaner-phone-email-inbox.mp4)
