---
title: Email search in your own words
type: development-update
status: draft
id: 662b3a85-30eb-4e87-b270-28d2174970d3
schemaVersion: 1
createdAt: 2026-12-19T23:30:00.000Z
updatedAt: 2026-12-21T02:00:00.000Z
description: Added full-screen email search to the phone PWA, including a
  locked-down "Ask the agent" mode that turns plain-language requests into Gmail
  queries.
tags:
  - agent-center
  - email
  - pwa
  - ai
media:
  - path: ask-about-a-receipt.mp4
    alt: 'On a phone, asking the email agent how much was paid for hosting, then opening the matching receipt. The mailbox, receipt and agent answer are fictional and staged.'
---

I added full-screen email search to Agent Center's phone PWA, plus a plain-language **Ask the agent** mode for when you can't remember the exact subject line or sender.

![Asking the email agent about a receipt on the phone](ask-about-a-receipt.mp4)

Tap the search button next to the email menu and you get instant matches from the loaded inbox, Gmail query support across all mail or just the inbox, people suggestions, filter chips, highlighted terms, recent searches, and paging. Open a thread, hit back, and your search state is still right where you left it.

For fuzzier lookups — like finding a receipt or a half-remembered thread — tapping **Ask the agent** hits `/api/email/agent-search`. The model turns your question into Gmail queries, the account runs them, reads the top 12 threads in full, and returns the matching threads with a short reason and a one-sentence answer. If the first pass finds nothing, it broadens the query once.

Email bodies are full of untrusted text, so I locked the agent down tightly. Email content is framed as untrusted data, the model has zero tools to call, and it can only pick from thread IDs the account actually returned.

You can pick which model and effort level the email agent uses under **Settings → Email** (`#/settings/email`), saved in `.agent-center/email-settings.json` with a reset back to the main default.

I also rounded out the rest of the mobile email flow: recipient autocomplete from recent threads and Google Contacts, contact photos in desktop and phone lists, infinite scroll, a dedicated full-page mobile composer, and working previews for PDFs, videos, and pinch-to-zoom images.

How are you handling prompt injection when you let models read untrusted data like email or web pages?
