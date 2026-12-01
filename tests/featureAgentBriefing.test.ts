import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'

import { connectClaudeProvider } from '../src/core/agents/agentModelSettings/agentModelSettings'
import { createFeatureAgent } from '../src/core/agents/featureAgents/featureAgents'
import { proposeDecisionDraft } from '../src/core/decisions/decisionDrafts/decisionDrafts'
import { loadFeatureBundle } from '../src/core/features/loadFeatureBundle/loadFeatureBundle'
import { mutateFeatureState } from '../src/core/repositories/stateRepository/stateRepository'
import { createAgentRunner } from '../src/server/agents/agentRunner/agentRunner'
import { createTempRepository } from './helpers/fixtures'

const fakeClaude = resolve(import.meta.dirname, 'helpers', 'fakeClaude.mjs')

const waitFor = async (props: { check: () => Promise<boolean>; label: string }) => {
  const deadline = Date.now() + 15_000
  while (Date.now() < deadline) {
    if (await props.check()) return
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  throw new Error(`Timed out waiting for ${props.label}.`)
}

// The feature briefing changes as drafts, questions, and approvals change. It
// rides in the user message, never the system prompt: Claude Code keeps the
// first system prompt when it resumes, so a briefing there goes stale.
test('a Claude feature agent gets the briefing first, and again only when the feature changed', async () => {
  const fixture = await createTempRepository()
  const scratch = await mkdtemp(join(tmpdir(), 'feature-briefing-test-'))
  const record = join(scratch, 'claude.jsonl')
  const previous = {
    command: process.env.AC_CLAUDE_COMMAND,
    record: process.env.FAKE_CLAUDE_RECORD,
    accounts: process.env.AGENT_CENTER_CLAUDE_ACCOUNTS,
  }
  process.env.AC_CLAUDE_COMMAND = fakeClaude
  process.env.FAKE_CLAUDE_RECORD = record
  process.env.AGENT_CENTER_CLAUDE_ACCOUNTS = join(scratch, 'accounts')
  const runner = createAgentRunner({ root: fixture.root })
  try {
    await connectClaudeProvider({ root: fixture.root, account: 'project' })
    const created = await createFeatureAgent({
      root: fixture.root,
      featureId: fixture.featureId,
      input: { name: 'Planner', modelId: 'claude-sonnet-5-5' },
    })
    const agent = created.agents.find((candidate) => candidate.name === 'Planner')!
    const turns = async () =>
      (await readFile(record, 'utf8').catch(() => ''))
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as { pid: number; input: string })
    const send = async (message: string) => {
      const before = (await turns()).length
      await runner.sendFeature({
        featureId: fixture.featureId,
        agentId: agent.id,
        message,
      })
      await waitFor({
        label: `the reply to "${message}"`,
        check: async () =>
          (await turns()).length > before &&
          !(
            await runner.inspectFeature({
              featureId: fixture.featureId,
              agentId: agent.id,
            })
          ).busy,
      })
      return (await turns()).at(-1)!
    }

    const first = await send('Plan the checkout flow.')
    assert.match(first.input, /^<feature-briefing>\nCurrent feature briefing/)
    assert.match(first.input, /Plan version: /)
    assert.match(first.input, /Plan the checkout flow\.$/)

    const second = await send('Continue.')
    assert.equal(second.input, 'Continue.')
    assert.equal(second.pid, first.pid)

    const bundle = await loadFeatureBundle({
      root: fixture.root,
      featureId: fixture.featureId,
    })
    await mutateFeatureState({
      featureId: fixture.featureId,
      stateFile: fixture.stateFile,
      mutate: (state) => {
        const result = proposeDecisionDraft({
          feature: bundle.feature,
          state,
          input: {
            title: 'Use a hosted payment page',
            context: 'Card data must not touch our servers.',
            decision: 'Redirect to the provider.',
            alternatives: [],
            rationale: 'Smaller compliance scope.',
            tradeoffs: [],
            affectedRequirementIds: [],
            affectedTaskIds: [],
            sources: [`features/${fixture.featureId}/feature.ts`],
          },
          author: { type: 'agent', id: 'Planner', agentId: agent.id },
          planVersion: bundle.planVersion,
          now: new Date().toISOString(),
        })
        return { state: result.state, result: result.draft }
      },
    })
    const third = await send('What changed?')
    assert.match(third.input, /The feature changed since your last message/)
    assert.match(third.input, /Use a hosted payment page/)
    assert.equal(third.pid, first.pid)
  } finally {
    runner.close()
    process.env.AC_CLAUDE_COMMAND = previous.command
    process.env.FAKE_CLAUDE_RECORD = previous.record
    process.env.AGENT_CENTER_CLAUDE_ACCOUNTS = previous.accounts
    if (previous.command === undefined) delete process.env.AC_CLAUDE_COMMAND
    if (previous.record === undefined) delete process.env.FAKE_CLAUDE_RECORD
    if (previous.accounts === undefined) delete process.env.AGENT_CENTER_CLAUDE_ACCOUNTS
    await fixture.cleanup()
    await rm(scratch, { recursive: true, force: true })
  }
})
