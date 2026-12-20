---
title: 'Keep the reply when an agent turn fails'
type: 'development-update'
status: 'draft'
id: 'bc81fa3d-fc2a-4af5-8704-547836522ba6'
schemaVersion: 1
createdAt: '2026-12-20T21:20:48.548Z'
updatedAt: '2026-12-20T21:20:48.548Z'
description: 'Agent Center preserves assistant text already streamed before a turn ends in an error.'
tags:
  - agent-center
  - agents
  - reliability
---

I fixed Agent Center so an agent's partial reply survives when its turn ends in an error.

If you've watched an agent write something useful and then hit a provider error, you still want the text it already gave you. The conversation now records that partial response before the error message.

The collector folds cumulative chunks together and skips repeated text, including text that only repeats the error. Both regular conversations and feature-agent runs use the same helper.

The turn still shows as failed. You just get to keep what was already written.
