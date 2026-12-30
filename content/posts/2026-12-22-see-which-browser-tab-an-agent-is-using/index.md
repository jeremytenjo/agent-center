---
title: See which browser tab an agent is using
type: development-update
status: published
id: bce0de8a-047f-4bda-96d1-35037ea86a76
schemaVersion: 1
createdAt: 2026-12-22T19:24:12.718Z
updatedAt: 2026-12-23T15:52:53.428Z
description: Browser tabs an agent is driving now show the same circling border
  as a running conversation.
tags:
  - agent-center
  - browser
  - agents
media:
  - path: browser-agent-tab.mp4
    alt: An agent in a demo project with fictional data opening a storefront tab in
      Agent Center's Browser panel and moving from the product page to the cart
      and checkout. A border circles the tab while the agent works and fades
      once it stops.
publications:
  - destination: portfolio
    status: published
    publishedAt: 2026-12-22T22:58:33.000Z
    url: https://www.jeremytenjo.com/build-log/see-which-browser-tab-an-agent-is-using
    verification: verified
  - destination: x
    accountId: 7061baeb-e02b-4231-aa2e-1d1ad181a987
    status: published
    publishedAt: 2026-12-22T23:05:00.000Z
    url: https://x.com/jeremy_tenjo/status/2135512194838311322
    externalId: '2135512194838311322'
    verification: verified
  - destination: dev-to
    status: published
    publishedAt: 2026-12-25T18:52:35.000Z
    url: https://dev.to/jeremytenjo/see-which-browser-tab-an-agent-is-using-1lbo
    externalId: "5370727"
    verification: verified
  - destination: bluesky
    status: published
    publishedAt: 2026-12-30T21:24:03.242Z
    url: https://bsky.app/profile/jeremytenjo.bsky.social/post/3n5w45e3k4k24
    externalId: at://did:plc:iia7ndjz6ootndiafj5ojpxg/app.bsky.feed.post/3n5w45e3k4k24
    verification: verified
---
When an agent tests your app in the built-in browser, it helps to know which tab is the agent's and which one is yours.

![An agent working through a storefront's checkout in its own tab](browser-agent-tab.mp4)

Tabs an agent is driving now get the same circling border as a running conversation. The border shows up as soon as the agent opens or acts on the tab, and it fades six seconds after its last action. Hover the tab and it tells you an agent is using it.
