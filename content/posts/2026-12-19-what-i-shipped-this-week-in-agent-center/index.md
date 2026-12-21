---
title: This week in Agent Center
type: development-update
status: draft
id: 27a745bc-7686-4609-b768-62d969adaf90
schemaVersion: 1
createdAt: 2026-12-19T02:16:37.351Z
updatedAt: 2026-12-20T23:21:17.121Z
description: A week of shipping in Agent Center — Personal Assistant, HQ, Recipes, a conversational email client, and a bigger phone PWA.
tags:
  - agent-center
  - weekly-update
  - devlog
media:
  - path: weekly-agent-center.mp4
    alt: A tour of Agent Center with fictional data, showing scheduled Jobs, an email conversation, a project HQ page, and browser profiles.
---

Big week on Agent Center — I pushed over a hundred commits across the desktop app and the phone PWA.

Most of the work went into turning Agent Center into a daily workspace you can live in across all your projects. I shipped a global Personal Assistant with scheduled Jobs, a background Recipes scheduler, and an HQ tab per project for Markdown pages, journal entries, and PostHog analytics.

Email moved into the app too. The email client reads connected Gmail accounts through the Gmail API/CLI, fires desktop notifications, and displays threads like text messages so long chains are easy to scan, while the Personal Assistant has read-only Gmail access over MCP. I also added shared browser profiles, a Computer Use tab in settings, and fixed browser tab flicker.

The paired phone PWA got a major upgrade. You can pair with a QR code, read your inbox, send an email thread straight to the assistant, swipe to settle conversations, and get push notifications that stay quiet when you already have the app open.

Around the rest of the desktop app, I unified global navigation so the Agents sidebar stays put across pages, added autosave and writing style settings to Content Studio, and wired up a Portfolio tab for publishing posts.

![Agent Center weekly recap demo](weekly-agent-center.mp4)
