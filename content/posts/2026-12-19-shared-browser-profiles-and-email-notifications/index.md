---
title: Shared browser profiles and email notifications
type: development-update
status: draft
id: d01205ec-f72e-4aaa-93af-20bc51bd0471
schemaVersion: 1
createdAt: 2026-12-19T02:16:14.801Z
updatedAt: 2026-12-19T23:58:00.000Z
description: Persistent browser profiles that carry logins across projects, plus unread email notifications in the global bell.
tags:
  - agent-center
  - browser-profiles
  - notifications
  - email
media:
  - path: shared-browser-profiles-email-notifications.mp4
    alt: Demo of switching a project from the shared Default browser profile to Work, then opening a synthetic unread email from the notification bell.
---

Signing into the same Google account and dashboards in every project's built-in browser gets old fast. I added shared browser profiles and email notifications to Agent Center so your logins follow you across repos.

Before this, every project's browser had its own isolated session. Now projects use a shared Default profile out of the box, carrying cookies and logins across projects.

If you need separate accounts, you can create custom named profiles in Settings → Browser (like Work or Personal) and reuse them on any project, or switch a project to Isolated when you want a session locked to just that repo. Deleting a custom profile clears its cookies and drops those projects back to Default.

I also wired connected email accounts into the global notification bell. Unread inbox threads sync in the background alongside agent activity and merge reviews, and each notification auto-archives once its thread is no longer unread. Click a notification and it opens that thread straight in the Email view.

If you use an embedded browser in your dev tools, do you prefer shared logins across projects or isolated sessions by default?

![Demo of shared browser profiles and email notifications](shared-browser-profiles-email-notifications.mp4)
