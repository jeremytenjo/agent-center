---
title: 'One app on my Mac and phone'
type: 'development-update'
status: 'draft'
id: '43548952-bdaf-438e-bca3-87a59077164a'
schemaVersion: 1
createdAt: '2026-12-20T21:20:48.548Z'
updatedAt: '2026-12-20T21:20:48.548Z'
description: 'Replaced separate phone screens with the main Agent Center app and a phone layout.'
tags:
  - agent-center
  - mobile
  - architecture
---

I moved Agent Center's phone experience onto the same app that runs on my Mac.

The phone used to have its own screens. Now it uses the main app's pages and components, with a phone layout that shows one screen at a time and puts Projects, Assistant, Email and Settings in a bottom bar.

Email is a good example: the inbox, thread view and compose logic are shared. Phone interactions like swiping left to archive sit around that shared UI.

There's also a host layer so components can check which actions are available. The paired phone gateway still decides which requests can reach the Mac; hiding a button isn't the access check.

It means giving up some freedom to design each screen independently, but I want fixes to the inbox or chat to carry across both devices.

How much UI do you share between desktop and mobile?
