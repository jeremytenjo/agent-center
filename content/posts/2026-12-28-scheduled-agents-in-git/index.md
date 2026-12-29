---
title: Scheduled agents that live in git
type: development-update
status: draft
id: 69462ed0-3972-49ba-ad19-b2c1610c38a2
schemaVersion: 1
createdAt: 2026-12-28T23:45:00.000Z
updatedAt: 2026-12-28T23:45:00.000Z
description: Start a Scheduled agent from New Agent to save a recurring project
  task and cron schedule in git, with its own filter and unread badge in the
  sidebar.
tags:
  - agent-center
  - agents
  - scheduling
media:
  - path: 01 - Filter and run a scheduled agent.mp4
    alt: A demo storefront project in Agent Center with a fictional nightly
      checks scheduled agent. Filtering the Agents sidebar to Scheduled shows
      the unread run, opening it reveals the git-tracked schedule bar, and
      clicking Run now triggers a fresh run.
---
Need an agent to run a nightly check or weekday summary? Pick Scheduled from New Agent and tell it what to do and when.

![Filtering to Scheduled agents and triggering a run from the schedule bar](01%20-%20Filter%20and%20run%20a%20scheduled%20agent.mp4)

It commits the task and schedule to your repo, runs in your Mac's local time, and keeps runs under their own sidebar filter.
