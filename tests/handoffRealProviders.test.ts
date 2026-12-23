import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  createAgentConversation,
  getAgentConversation,
} from '../src/core/agents/agentConversations/agentConversations'
import {
  connectAntigravityProvider,
  connectClaudeProvider,
  importProviderModel,
  readAgentModelSettings,
  setCodexAccountId,
} from '../src/core/agents/agentModelSettings/agentModelSettings'
import {
  assignHandoffDestination,
  createHandoff,
  getHandoff,
} from '../src/modules/handoffs/core/handoffs/handoffs'
import { authorizeInitiative } from '../src/modules/handoffs/core/initiativeAuthorization/initiativeAuthorization'
import {
  createInitiative,
  requestInitiativeAuthorization,
} from '../src/modules/handoffs/core/initiatives/initiatives'
import { getHandoffView } from '../src/modules/handoffs/core/handoffViews/handoffViews'
import { getRunReport } from '../src/modules/handoffs/core/handoffReports/handoffReports'
import { requestHandoffDispatch } from '../src/modules/handoffs/core/handoffDispatch/handoffDispatch'
import { respondToClarification } from '../src/modules/handoffs/core/handoffClarifications/answerClarification/answerClarification'
import { createConversationRuntimeSupervisor } from '../src/server/agents/runtimeRecovery/supervisor'
import { MANAGER_AGENT_TYPE_ID } from '../src/schemas/agentType.schema'
import { createTempRepository } from './helpers/fixtures'

/**
 * Opt-in: runs one handoff on each real provider named in AC_REAL_PROVIDERS
 * (comma list of claude, codex, antigravity, deepseek), using this machine's own
 * sign-ins. The provider's agent must call the handoff tools itself: read its
 * assignment and submit a report. Skipped in `npm run test`. Uses small
 * models and a one-line task, but it does spend from your plans. DeepSeek
 * needs `dsh` on PATH (or AC_DSH_COMMAND) and DEEPSEEK_API_KEY in the
 * environment; the key is passed to dsh, never read or logged here.
 *
 *   AC_REAL_PROVIDERS=claude,codex,antigravity,deepseek node --import tsx \
 *     --import ./tests/setupTestEnv.ts --test tests/handoffRealProviders.test.ts
 */

const requested = (process.env.AC_REAL_PROVIDERS ?? '')
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean)

const realCommand = (name: string): string =>
  ({ codex: '/opt/homebrew/bin/codex', claude: join(homedir(), '.local/bin/claude') })[
    name
  ] ?? name

async function waitFor(props: {
  check: () => Promise<boolean>
  label: string
  ms: number
}) {
  const deadline = Date.now() + props.ms
  while (Date.now() < deadline) {
    if (await props.check()) return
    await new Promise((done) => setTimeout(done, 500))
  }
  throw new Error(`Timed out waiting for ${props.label}.`)
}

async function stopSupervisor(props: { root: string }): Promise<void> {
  const hash = createHash('sha256').update(props.root).digest('hex').slice(0, 24)
  const owner = await readFile(
    join(tmpdir(), `ac-runtime-${process.getuid?.() ?? 'user'}-${hash}`, 'owner.json'),
    'utf8',
  )
    .then((data) => JSON.parse(data) as { root: string; pid: number })
    .catch(() => null)
  if (owner?.root === props.root && owner.pid > 1) {
    try {
      process.kill(owner.pid, 'SIGTERM')
    } catch {
      /* Already exited. */
    }
  }
}

/** Prepares the provider in the fixture project and returns the model to run. */
async function prepareProvider(props: {
  provider: string
  root: string
  scratch: string
}): Promise<{ modelId: string; effort: string }> {
  if (props.provider === 'claude') {
    process.env.AC_CLAUDE_COMMAND = realCommand('claude')
    delete process.env.AGENT_CENTER_CLAUDE_ACCOUNTS
    await connectClaudeProvider({ root: props.root, account: 'machine' })
    return { modelId: 'claude-haiku-5-5', effort: 'medium' }
  }
  if (props.provider === 'codex') {
    // The project's Codex account points at this machine's own Codex home, so
    // the CLI uses its existing sign-in. Agent Center never reads the token.
    process.env.AC_CODEX_COMMAND = realCommand('codex')
    process.env.AGENT_CENTER_CODEX_ACCOUNTS = props.scratch
    const projectPath = await realpath(props.root)
    await writeFile(
      join(props.scratch, 'accounts.json'),
      JSON.stringify({
        schemaVersion: 1,
        accounts: [
          {
            id: 'machine-home',
            name: 'Machine',
            home: process.env.CODEX_HOME ?? join(homedir(), '.codex'),
            projectPath,
            projectName: 'fixture',
          },
        ],
      }),
    )
    await importProviderModel({
      root: props.root,
      providerName: 'OpenAI',
      modelId: 'gpt-6.1-terra',
      label: 'GPT-6.1 Terra',
    })
    await setCodexAccountId({ root: props.root, accountId: 'machine-home' })
    return { modelId: 'gpt-6.1-terra', effort: 'low' }
  }
  if (props.provider === 'antigravity') {
    await connectAntigravityProvider({ root: props.root })
    const { settings } = await readAgentModelSettings({ root: props.root })
    const model = settings.models.find((item) => item.runtime === 'antigravity')
    assert.ok(model, 'Antigravity returned no models')
    return { modelId: model.id, effort: 'medium' }
  }
  if (props.provider === 'deepseek') {
    assert.ok(process.env.DEEPSEEK_API_KEY, 'Set DEEPSEEK_API_KEY to run DeepSeek.')
    // The default DeepSeek model reads its key from DEEPSEEK_API_KEY. Connect
    // the provider (without storing the key), or the conversation falls back
    // to the connected Claude model once the Manager connects Claude.
    await importProviderModel({
      root: props.root,
      providerName: 'DeepSeek',
      modelId: 'deepseek-flash',
      label: 'DeepSeek-V4.1 Flash',
    })
    return { modelId: 'deepseek-flash', effort: 'low' }
  }
  throw new Error(`Unknown provider ${props.provider}.`)
}

const CLARIFY_INSTRUCTIONS =
  'Do not run commands and do not change any files. Call handoff_get_assignment. Then call handoff_request_clarification with the question "Which colour word should I report?" and end your turn without reporting. When the Manager\'s answer arrives, call handoff_submit_report with outcome "completed" and a summary that is exactly the colour word the Manager gave, then reply "Ready."'

/**
 * `report`: read the assignment and report. `clarify`: ask the Manager through
 * handoff_request_clarification, end the turn, and report the Manager's
 * answer from the same run once it arrives; the test answers as the Manager
 * through core. `manager`: the same, but the Manager is a real conversation on
 * the provider under test and answers in its own turn with
 * handoff_clarification_respond, from what its initiative says.
 */
const scenarios = {
  report: {
    name: 'reads its handoff and reports through the tools',
    instructions:
      'Do not run commands and do not change any files. Call handoff_get_assignment, then call handoff_submit_report with outcome "completed" and the summary "Handoff tools work.", then reply "Ready."',
  },
  clarify: {
    name: 'asks its Manager and reports the answer from the same run',
    instructions: CLARIFY_INSTRUCTIONS,
  },
  manager: {
    name: 'gets its answer from a real Manager turn and reports it',
    instructions: CLARIFY_INSTRUCTIONS,
  },
} as const

for (const provider of ['claude', 'codex', 'antigravity', 'deepseek'])
  for (const scenario of ['report', 'clarify', 'manager'] as const) {
    test(
      `a real ${provider} agent ${scenarios[scenario].name}`,
      { skip: !requested.includes(provider), timeout: 300_000 },
      async () => {
        const fixture = await createTempRepository()
        const scratch = await mkdtemp(join(tmpdir(), `ac-real-${provider}-`))
        const previous = { ...process.env }
        // The Manager stays on the deterministic fake unless Claude itself is under test.
        process.env.AC_CLAUDE_COMMAND = join(
          import.meta.dirname,
          'helpers',
          'fakeClaude.mjs',
        )
        process.env.FAKE_CLAUDE_SDK_DIR = join(
          import.meta.dirname,
          '..',
          'node_modules',
          '@modelcontextprotocol',
          'sdk',
        )
        const { root } = fixture
        try {
          const model = await prepareProvider({ provider, root, scratch })
          if (provider !== 'claude')
            await connectClaudeProvider({ root, account: 'project' })
          const runtime = createConversationRuntimeSupervisor({ root })
          try {
            const manager = await createAgentConversation({
              root,
              input: {
                typeId: MANAGER_AGENT_TYPE_ID,
                title: 'Coordinate',
                ...(scenario === 'manager'
                  ? model
                  : { modelId: 'claude-haiku-5-5', effort: 'low' }),
              },
            })
            const implementation = await createAgentConversation({
              root,
              input: { typeId: 'task', title: `Implement on ${provider}`, ...model },
            })
            const { initiative } = await createInitiative({
              root,
              input: {
                managerConversationId: manager.id,
                title: 'Provider check',
                objective:
                  scenario === 'manager'
                    ? 'Confirm the handoff tools work. If your implementation agent asks which colour word to report, answer it yourself with handoff_clarification_respond: the colour word is teal. Do not escalate that question.'
                    : 'Confirm the handoff tools work.',
                scope: { scope: 'Answer only. Do not change files.' },
              },
            })
            await requestInitiativeAuthorization({
              root,
              initiativeId: initiative.id,
              expectedScopeVersion: 1,
            })
            await authorizeInitiative({
              root,
              initiativeId: initiative.id,
              input: {
                confirmHuman: true,
                authorizedBy: 'Verifier',
                expectedScopeVersion: 1,
              },
              trustedHost: true,
            })
            const { handoff } = await createHandoff({
              root,
              input: {
                initiativeId: initiative.id,
                title: 'Say ready',
                objective: 'Confirm you can read this handoff.',
                revision: {
                  objective: 'Confirm you can read this handoff.',
                  instructions: scenarios[scenario].instructions,
                },
              },
            })
            await assignHandoffDestination({
              root,
              handoffId: handoff.id,
              input: { conversationId: implementation.id, expectedConversationId: null },
            })
            await requestHandoffDispatch({
              root,
              callerConversationId: manager.id,
              handoffId: handoff.id,
            })
            // Any request starts the supervisor, whose coordinator then dispatches.
            await runtime.inspect({ conversationId: manager.id })

            const dump = async () => {
              const state = await runtime.inspect({ conversationId: implementation.id })
              const details = await getHandoff({ root, handoffId: handoff.id })
              return JSON.stringify(
                {
                  handoff: details.handoff.status,
                  attention: details.handoff.attentionReason,
                  runs: details.runs.map((run) => ({
                    status: run.status,
                    failure: run.failure,
                  })),
                  busy: state.busy,
                  runtimeError: (state as { runtimeError?: unknown }).runtimeError,
                  question: (state as { question?: unknown }).question,
                  approval: (state as { approval?: unknown }).approval,
                  messages: state.conversation.messages.map(
                    (message) => `${message.role}: ${message.text.slice(0, 400)}`,
                  ),
                },
                null,
                2,
              )
            }
            if (scenario === 'clarify') {
              await waitFor({
                label: `the ${provider} agent to ask its Manager`,
                ms: Number(process.env.AC_REAL_PROVIDERS_WAIT_MS ?? 240_000),
                check: async () =>
                  (
                    await getHandoffView({ root, handoffId: handoff.id })
                  ).clarifications.some((item) => item.status === 'awaiting_manager'),
              }).catch(async (error) => {
                throw new Error(`${(error as Error).message}\n${await dump()}`)
              })
              const question = (
                await getHandoffView({ root, handoffId: handoff.id })
              ).clarifications.find((item) => item.status === 'awaiting_manager')!
              await respondToClarification({
                root,
                callerConversationId: manager.id,
                clarificationId: question.id,
                input: { answer: 'Report the colour word teal.' },
              })
            }
            await waitFor({
              label: `the ${provider} run to finish`,
              ms: Number(process.env.AC_REAL_PROVIDERS_WAIT_MS ?? 240_000),
              check: async () => {
                const { runs } = await getHandoff({ root, handoffId: handoff.id })
                return Boolean(
                  runs[0] && !['reserved', 'running'].includes(runs[0].status),
                )
              },
            }).catch(async (error) => {
              throw new Error(`${(error as Error).message}\n${await dump()}`)
            })
            const details = await getHandoff({ root, handoffId: handoff.id })
            const thread = await getAgentConversation({ root, id: implementation.id })
            const transcript = thread.messages
              .map((message) => `${message.role}: ${message.text.slice(0, 300)}`)
              .join('\n')
            // The conversation really ran on the provider under test, not a fallback.
            assert.equal(thread.modelId, model.modelId)
            if (provider === 'codex') assert.ok(thread.threadId, 'no Codex thread')
            else if (provider === 'deepseek')
              assert.ok(thread.dshSessionId, 'no DeepSeek session')
            else
              assert.match(
                thread.dshSessionId ?? '',
                new RegExp(`^${provider}:(?!e2e-session)`),
                'no native session',
              )
            assert.equal(details.runs[0].status, 'completed', transcript)
            const { report } = await getRunReport({ root, runId: details.runs[0].id })
            assert.equal(report?.outcome, 'completed')
            if (scenario === 'report')
              assert.equal(report?.summary, 'Handoff tools work.')
            else {
              // The answer reached the provider and the same run reported it.
              assert.match(report?.summary ?? '', /teal/i)
              assert.equal(details.runs.length, 1)
              const view = await getHandoffView({ root, handoffId: handoff.id })
              assert.deepEqual(
                view.clarifications.map((item) => item.status),
                ['resolved'],
              )
              if (scenario === 'manager') {
                // The Manager's own turn answered: no person, no escalation.
                const [answered] = view.clarifications
                assert.deepEqual(answered.response?.respondedBy, {
                  kind: 'manager',
                  conversationId: manager.id,
                })
                assert.equal(answered.escalation, null)
                assert.match(answered.response?.answer ?? '', /teal/i)
              }
            }
            assert.equal(report?.conversationId, implementation.id)
            if (process.env.AC_REAL_PROVIDERS_VERBOSE)
              console.log(
                JSON.stringify(
                  {
                    provider,
                    report,
                    transcript,
                    thread: {
                      threadId: thread.threadId,
                      dshSessionId: thread.dshSessionId,
                    },
                  },
                  null,
                  2,
                ),
              )
            assert.equal(details.handoff.status, 'awaiting_review')
            await waitFor({
              label: 'the report to reach the Manager',
              ms: 120_000,
              check: async () =>
                (await getAgentConversation({ root, id: manager.id })).messages.some(
                  (message) => message.handoff?.kind === 'report',
                ),
            })
          } finally {
            runtime.close()
            await stopSupervisor({ root })
          }
        } finally {
          process.env = previous
          await rm(scratch, { recursive: true, force: true })
          await fixture.cleanup()
        }
      },
    )
  }
