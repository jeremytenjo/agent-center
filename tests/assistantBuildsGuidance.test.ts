import assert from 'node:assert/strict'
import test from 'node:test'

import { SETUP_ASSISTANT_AGENT_TYPE_PROMPT } from '../src/schemas/agentType.schema'

test('the Agent Center Assistant develops Preview without touching Agent Center', () => {
  const prompt = SETUP_ASSISTANT_AGENT_TYPE_PROMPT
  assert.match(prompt, /Developing Agent Center itself/)
  // It knows which build it runs in and where its edits land.
  assert.match(
    prompt,
    /AGENT_CENTER_BUILD` is `dev` in Preview and `everyday` in Agent Center/,
  )
  assert.match(prompt, /leave the everyday app unchanged/)
  assert.match(prompt, /Always make your changes visible in Agent Center Preview/)
  assert.match(prompt, /including uncommitted edits/)
  assert.match(prompt, /If Preview is closed, start/)
  assert.doesNotMatch(prompt, /git -C <checkout> merge/)
  // Agent Center changes only through a promotion and a manual Update.
  assert.match(
    prompt,
    /Never run `npm run promote`, update, restart, or roll back Agent Center unless the person asks/,
  )
  assert.match(prompt, /only when the person clicks it/)
  assert.match(prompt, /Never edit an applied migration/)
})
