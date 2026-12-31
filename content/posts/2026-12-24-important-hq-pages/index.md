---
title: Mark HQ pages as important
type: development-update
status: published
id: a1f4c820-6b9e-4d3a-9e12-7c5b2f8d4a01
schemaVersion: 1
createdAt: 2026-12-24T13:51:10.000Z
updatedAt: 2026-12-31T15:18:00.000Z
description: Right-click any HQ page to star it as important and surface a count
  badge on the HQ tab.
tags:
  - agent-center
  - hq
  - organization
media:
  - path: 01 - Mark HQ pages as important.mp4
    alt: A demo storefront project in Agent Center with fictional HQ pages
      (Launch decisions, Shipping rates, and a Checklists folder containing
      Release checklist). Right-clicking Launch decisions and Release checklist
      to select Mark as important adds yellow stars in the sidebar and
      increments the HQ tab badge to 2; choosing Remove important clears the
      star and drops the badge back to 1.
publications:
  - destination: portfolio
    status: published
    publishedAt: 2026-12-31T15:10:30.000Z
    url: https://www.jeremytenjo.com/build-log/mark-hq-pages-as-important
    verification: verified
  - destination: dev-to
    status: published
    publishedAt: 2026-12-31T15:13:00.000Z
    url: https://dev.to/jeremytenjo/mark-hq-pages-as-important-1g28
    verification: verified
  - destination: bluesky
    status: published
    publishedAt: 2026-12-31T15:14:00.000Z
    url: https://bsky.app/profile/jeremytenjo.bsky.social/post/3n5xxysddrs27
    externalId: at://did:plc:iia7ndjz6ootndiafj5ojpxg/app.bsky.feed.post/3n5xxysddrs27
    verification: verified
  - destination: x
    status: published
    publishedAt: 2026-12-31T15:17:00.000Z
    url: https://x.com/jeremy_tenjo/status/2138656028967223719
    externalId: "2138656028967223719"
    verification: verified
---
Some HQ pages are reference docs you only check once in a while. Others are active notes or decisions you want right in front of you.

![Right-clicking HQ pages in the sidebar to mark them as important and surface the count badge on the HQ tab](01%20-%20Mark%20HQ%20pages%20as%20important.mp4)

Right-click any page in the HQ sidebar and pick "Mark as important" (or "Remove important" to clear it). Important pages get a yellow star next to their title in the sidebar.

The HQ tab also shows a badge with the total number of important pages, including ones nested inside folders or under other pages. Because the flag is saved in the page's front matter, it stays tracked with the project instead of living only in local app state.