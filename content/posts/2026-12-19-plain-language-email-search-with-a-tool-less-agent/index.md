---
title: Letting an agent search my email safely
type: development-update
status: published
id: 662b3a85-30eb-4e87-b270-28d2174970d3
schemaVersion: 1
createdAt: 2026-12-19T23:30:00.000Z
updatedAt: 2026-12-25T15:14:49.214Z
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
    alt: On a phone, asking the email agent how much was paid for hosting, then
      opening the matching receipt. The mailbox, receipt and agent answer are
      fictional and staged.
publications:
  - destination: portfolio
    status: published
    publishedAt: 2026-12-25T14:40:00.000Z
    url: https://www.jeremytenjo.com/build-log/letting-an-agent-search-my-email-safely
    verification: verified
  - destination: x
    accountId: 7061baeb-e02b-4231-aa2e-1d1ad181a987
    status: published
    scheduledAt: 2026-12-23T18:00:00.000Z
    publishedAt: 2026-12-25T14:58:00.000Z
    url: https://x.com/jeremy_tenjo/status/2136477321171517461
    externalId: "2136477321171517461"
    verification: verified
  - destination: dev-to
    status: published
    publishedAt: 2026-12-25T18:53:27.000Z
    url: https://dev.to/jeremytenjo/letting-an-agent-search-my-email-safely-12l3
    externalId: "5370733"
    verification: verified
  - destination: bluesky
    status: published
    publishedAt: 2026-12-30T21:10:49.954Z
    url: https://bsky.app/profile/jeremytenjo.bsky.social/post/3n5w3fpn2p224
    externalId: at://did:plc:iia7ndjz6ootndiafj5ojpxg/app.bsky.feed.post/3n5w3fpn2p224
    verification: verified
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
