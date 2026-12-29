---
title: A clearer download button for attachments
type: development-update
status: scheduled
id: e5b8a264-0f3c-4b7e-9c56-b09f6d2b8e05
schemaVersion: 1
createdAt: 2026-12-24T13:51:10.000Z
updatedAt: 2026-12-29T16:39:15.225Z
description: The Download action in the queued-message attachment preview is now
  an outlined button with an icon.
tags:
  - agent-center
  - ui
  - attachments
schedule:
  - destination: portfolio
    scheduledAt: 2026-12-30T14:00:00.000Z
    timeZone: America/Toronto
  - destination: dev-to
    scheduledAt: 2026-12-30T14:00:00.000Z
    timeZone: America/Toronto
  - destination: x
    account: x:@jeremy_tenjo
    scheduledAt: 2026-12-30T14:00:00.000Z
    timeZone: America/Toronto
---
When you queue a message for a busy agent, you can click the attachment thumbnail to preview the files. The "Download" action there was a plain text link tucked beside the filename and size, so it was easy to miss.

It's now an outlined button with a download icon, pinned to the right of each file's row. Saving a copy of what you attached is one obvious click.