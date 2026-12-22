---
title: Letting an agent search my email safely
type: development-update
status: scheduled
id: 662b3a85-30eb-4e87-b270-28d2174970d3
schemaVersion: 1
createdAt: 2026-12-19T23:30:00.000Z
updatedAt: 2026-12-22T19:04:26.783Z
description: Email search in Agent Center can now take a plain-language
  question, answered by an agent with no tools that treats every email as
  untrusted.
tags:
  - agent-center
  - email
  - ai
  - security
media:
  - path: ask-about-a-receipt.mp4
    alt: 'On a phone, asking the email agent how much was paid for hosting, then
      opening the matching receipt. The mailbox, receipt and agent answer are
      fictional and staged.'
publications:
  - destination: x
    accountId: 7061baeb-e02b-4231-aa2e-1d1ad181a987
    status: scheduled
    scheduledAt: 2026-12-23T18:00:00.000Z
---

I wanted to ask my inbox "how much did I pay for hosting?" instead of guessing at subject lines. But letting a model read email means letting strangers write part of its prompt.

![Asking the email agent about a receipt on the phone](ask-about-a-receipt.mp4)

Email search now has an **Ask the agent** mode. The model turns your question into Gmail searches, Agent Center runs them, and the model reads the top 12 threads in full. You get the matching threads, a short reason for each, and a one-sentence answer. If nothing matches, it broadens the search once.

Because any email could contain instructions aimed at the model, I kept it on a short leash:

- Email content is marked as untrusted data, never as instructions.
- The model has no tools, so there's nothing it can be tricked into running.
- It can only point at threads the search actually returned, so it can't invent a result.

The worst a hostile email can do is skew the answer you get.

You can pick the model and effort the email agent uses in Settings → Email.

Regular search is still there for exact lookups, with Gmail search syntax, people suggestions, filters and recent searches.
