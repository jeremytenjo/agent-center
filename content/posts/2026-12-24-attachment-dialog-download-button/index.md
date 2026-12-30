---
title: A clearer download button for attachments
type: development-update
status: published
id: e5b8a264-0f3c-4b7e-9c56-b09f6d2b8e05
schemaVersion: 1
createdAt: 2026-12-24T13:51:10.000Z
updatedAt: 2026-12-30T15:14:00.000Z
description: The Download action in the queued-message attachment preview is now
  an outlined button with an icon.
tags:
  - agent-center
  - ui
  - attachments
media:
  - path: 01 - A clearer download button for attachments.mp4
    alt: A fictional storefront conversation in Agent Center with a queued
      message containing a markdown release notes attachment. Clicking the
      attachment thumbnail opens the preview dialog with an outlined Download
      button and icon pinned to the right of the file row.
publications:
  - destination: portfolio
    status: published
    publishedAt: 2026-12-30T15:11:30.000Z
    url: https://www.jeremytenjo.com/build-log/attachment-dialog-download-button
    verification: verified
  - destination: dev-to
    status: published
    publishedAt: 2026-12-30T15:12:00.000Z
    url: https://dev.to/jeremytenjo/a-clearer-download-button-for-attachments-2kfa
    verification: verified
  - destination: bluesky
    status: published
    publishedAt: 2026-12-30T21:26:58.748Z
    url: https://bsky.app/profile/jeremytenjo.bsky.social/post/3n5w4clgjik24
    externalId: at://did:plc:iia7ndjz6ootndiafj5ojpxg/app.bsky.feed.post/3n5w4clgjik24
    verification: verified
---
When you queue a message for a busy agent, you can click the attachment thumbnail to preview the files. The "Download" action there was a plain text link tucked beside the filename and size, so it was easy to miss.

![Opening a queued message attachment preview dialog showing the outlined Download button with an icon](01%20-%20A%20clearer%20download%20button%20for%20attachments.mp4)

It's now an outlined button with a download icon, pinned to the right of each file's row. Saving a copy of what you attached is one obvious click.
