---
title: 'Attachments in email compose and replies'
type: 'development-update'
status: 'draft'
id: 'bfa77349-8c9e-4c10-ad64-d00b11c7b65d'
schemaVersion: 1
createdAt: '2026-12-20T21:20:48.548Z'
updatedAt: '2026-12-20T21:20:48.548Z'
description: 'Added file attachments to new emails and replies in Agent Center.'
tags:
  - agent-center
  - email
  - attachments
---

I added file attachments to new emails and replies in Agent Center.

You can attach up to 10 files, with a combined limit of 25 MB. The composer checks both limits before encoding the files for the send API.

This uses the shared email implementation on desktop and phone, so you can include a file while replying from either device.

A small update, but it closes a gap in the email flow: reading a thread and writing a reply now includes the files you need to send with it.
