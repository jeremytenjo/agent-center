import { join, resolve } from 'node:path'

import { expect, test, type Page } from '@playwright/test'

import { connectClaude, E2E_AGENT_MODEL } from '../fixtures/connectClaude/connectClaude'
import { launchApp, type LaunchedApp } from '../fixtures/launchApp/launchApp'
import {
  answerDialog,
  conversationOf,
  focusProjectWindow,
  managerTurn,
  type Conversation,
  type Initiative,
} from '../fixtures/managerTurns/managerTurns'

/**
 * Provider requests during a handoff, in the desktop app, on the
 * deterministic fake Claude Code and Codex CLIs (not proof that real
 * providers behave the same):
 *
 * - A Codex permission request is the person's alone. It counts as its own
 *   attention, never reaches the Manager, cannot be answered over the local
 *   API without the desktop host, and the person's Allow resumes the run.
 * - A native provider question (the DSH question bridge's files) in the
 *   shared project checkout stays with the person, because the Manager cannot
 *   run beside a live turn there; the person's answer resumes the run.
 * - With agent worktrees, the same native question goes to the Manager, whose
 *   answer is handed to the provider and resumes the run.
 */

const repositoryRoot = resolve(import.meta.dirname, '..', '..')
const CODEX_MODEL = { id: 'gpt-6.1-terra', label: 'GPT-6.1 Terra' }
const shots = process.env.E2E_SCREENSHOT_DIR

async function shot(window: Page, name: string): Promise<void> {
  if (shots) await window.screenshot({ path: join(shots, `${name}.png`) })
}

type Attention = { kind: string; reason: string }
type View = {
  runs: { status: string }[]
  reports: { summary: string }[]
  attention: Attention | null
  attentions: Attention[]
  clarifications: { status: string; source: string; question: string }[]
}
type Details = {
  handoff: { status: string }
  runs: { id: string; status: string; destinationConversationId: string | null }[]
}
type Overview = { summary: { attention: number } }

/** A Manager with an authorized initiative, through the card and native confirmation. */
async function authorizedManager(launched: LaunchedApp) {
  const { conversation: manager } = await launched.api<{ conversation: Conversation }>({
    path: '/api/agent-conversations',
    body: { typeId: 'manager', title: 'Coordinate', ...E2E_AGENT_MODEL },
  })
  const [created] = await managerTurn({
    launched,
    conversationId: manager.id,
    calls: [
      {
        tool: 'initiative_create',
        args: {
          title: 'Ship the migration',
          objective: 'Migrate the events table.',
          scope: { scope: 'Migrate the events table.', requirements: ['Migrate'] },
        },
      },
    ],
  })
  const initiativeId = (created as { initiative: Initiative }).initiative.id
  await managerTurn({
    launched,
    conversationId: manager.id,
    calls: [
      {
        tool: 'initiative_request_authorization',
        args: { id: initiativeId, expectedScopeVersion: 1 },
      },
    ],
  })
  await openConversation(launched, manager.id)
  const card = launched.window.getByTestId('initiative-authorization-card')
  await expect(card).toBeVisible({ timeout: 10_000 })
  await answerDialog({ launched, button: 1 })
  await card.getByRole('button', { name: 'Authorize' }).click()
  await expect
    .poll(
      async () =>
        (
          await launched.api<{ initiative: Initiative }>({
            path: `/api/initiatives/${initiativeId}`,
          })
        ).initiative.status,
      { timeout: 15_000 },
    )
    .toBe('authorized')
  return { manager, initiativeId }
}

async function openConversation(launched: LaunchedApp, id: string) {
  await launched.window.goto(`${launched.serverUrl}/#/?conversation=${id}`)
  await expect(
    launched.window.getByRole('textbox', { name: 'Message this agent' }),
  ).toBeVisible()
}

async function dispatch(props: {
  launched: LaunchedApp
  managerId: string
  initiativeId: string
  title: string
  instructions: string
}): Promise<string> {
  const [made] = await managerTurn({
    launched: props.launched,
    conversationId: props.managerId,
    calls: [
      {
        tool: 'handoff_create',
        args: {
          initiativeId: props.initiativeId,
          title: props.title,
          revision: { objective: props.title, instructions: props.instructions },
        },
      },
    ],
  })
  const id = (made as { handoff: { id: string } }).handoff.id
  await managerTurn({
    launched: props.launched,
    conversationId: props.managerId,
    calls: [{ tool: 'handoff_dispatch', args: { id } }],
  })
  return id
}

const viewOf = (launched: LaunchedApp, handoffId: string) =>
  launched.api<View>({ path: `/api/handoffs/${handoffId}?evidence=1` })
const detailsOf = (launched: LaunchedApp, handoffId: string) =>
  launched.api<Details>({ path: `/api/handoffs/${handoffId}` })
const attentionCount = async (launched: LaunchedApp) =>
  (await launched.api<Overview>({ path: '/api/handoffs/overview?filter=attention' }))
    .summary.attention
/** The latest report's summary, once its run completed. */
const reportSummary = async (launched: LaunchedApp, handoffId: string) => {
  const view = await viewOf(launched, handoffId)
  if (view.runs.at(-1)?.status !== 'completed') return null
  return view.reports.at(-1)?.summary ?? null
}
/** Handoff turns the Manager received of a kind, by delivered notice. */
const managerNotices = async (launched: LaunchedApp, managerId: string, kind: string) =>
  (await conversationOf(launched, managerId)).messages.filter(
    (message) => message.handoff?.kind === kind,
  ).length

test.describe('provider requests in the shared project checkout', () => {
  let launched: LaunchedApp

  test.beforeAll(async () => {
    launched = (
      await launchApp({
        env: {
          AC_CODEX_COMMAND: join(repositoryRoot, 'tests', 'helpers', 'fakeCodex.mjs'),
        },
      })
    ).launched
    await connectClaude({ launched })
    await launched.api({
      path: '/api/agent-models/import',
      body: { providerName: 'OpenAI', modelId: CODEX_MODEL.id, label: CODEX_MODEL.label },
    })
  })

  test.afterAll(async () => {
    await launched?.close()
  })

  test('a Codex permission request stays with the person and their Allow resumes the run', async () => {
    test.setTimeout(240_000)
    const { manager, initiativeId } = await authorizedManager(launched)
    // New implementation conversations start on the fake Codex; the Manager
    // keeps the Claude model it was created with.
    await launched.api({ path: `/api/agent-models/${CODEX_MODEL.id}/default`, body: {} })
    try {
      const handoffId = await dispatch({
        launched,
        managerId: manager.id,
        initiativeId,
        title: 'Run the migration',
        instructions:
          'Run the events migration.\nrequest-permission:npm run migrate -- --production',
      })
      await expect
        .poll(
          async () => (await viewOf(launched, handoffId)).attentions.map((a) => a.kind),
          { timeout: 60_000 },
        )
        .toEqual(['permission'])
      expect(await attentionCount(launched)).toBe(1)
      // The Manager neither sees nor answers the permission.
      expect((await viewOf(launched, handoffId)).clarifications).toEqual([])
      expect(await managerNotices(launched, manager.id, 'clarification_request')).toBe(0)

      const { runs } = await detailsOf(launched, handoffId)
      const implementationId = runs[0].destinationConversationId!
      const implementation = await conversationOf(launched, implementationId)
      expect((implementation as Conversation & { modelId?: string }).modelId).toBe(
        CODEX_MODEL.id,
      )
      const inspection = await launched.api<{ approval: { id: string } | null }>({
        path: `/api/agent-conversations/${implementationId}`,
      })
      expect(inspection.approval).not.toBeNull()

      // An agent that reaches the local API cannot allow it for the person.
      const forged = await fetch(
        `${launched.serverUrl}/api/agent-conversations/${implementationId}/approvals/${encodeURIComponent(inspection.approval!.id)}`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ decision: 'accept' }),
        },
      )
      expect(forged.status).toBe(403)

      // The Handoffs panel lists it as the person's, linking to the conversation.
      await openConversation(launched, manager.id)
      await launched.window.getByRole('tab', { name: /^Handoffs/ }).click()
      const panel = launched.window.getByTestId('handoffs-panel')
      await panel
        .getByTestId('handoff-row')
        .filter({ hasText: 'Run the migration' })
        .click()
      const detail = launched.window.getByTestId('handoff-detail')
      await expect(detail.getByText(/permission/i).first()).toBeVisible()
      await shot(launched.window, 'p6-1-permission-attention')

      // The person allows it in the implementation conversation.
      await openConversation(launched, implementationId)
      const allow = launched.window.getByRole('button', { name: 'Allow', exact: true })
      await expect(allow).toBeVisible({ timeout: 15_000 })
      await shot(launched.window, 'p6-2-permission-card')
      await focusProjectWindow({ launched })
      await allow.click()
      await expect
        .poll(() => reportSummary(launched, handoffId), { timeout: 60_000 })
        .toBe('Fake Codex implemented the handoff (accept).')
      expect((await detailsOf(launched, handoffId)).runs).toHaveLength(1)
      expect((await viewOf(launched, handoffId)).attentions).toEqual([])
      const history = await launched.api<{ events: { type: string }[] }>({
        path: `/api/initiatives/${initiativeId}/history?limit=500`,
      })
      const types = history.events.map((event) => event.type)
      expect(types).toContain('permission_requested')
      expect(types).toContain('permission_resolved')
    } finally {
      await launched.api({
        path: `/api/agent-models/${E2E_AGENT_MODEL.modelId}/default`,
        body: {},
      })
    }
  })

  test('a native question in the shared checkout stays with the person', async () => {
    test.setTimeout(240_000)
    const { manager, initiativeId } = await authorizedManager(launched)
    const handoffId = await dispatch({
      launched,
      managerId: manager.id,
      initiativeId,
      title: 'Back up first',
      instructions:
        'Migrate the events table.\nnative-question:Should I back up the table first?',
    })
    await expect
      .poll(
        async () => (await viewOf(launched, handoffId)).attentions.map((a) => a.kind),
        { timeout: 60_000 },
      )
      .toEqual(['clarification'])
    // The Manager shares the checkout with the live turn, so it is not asked.
    expect((await viewOf(launched, handoffId)).clarifications).toEqual([])
    expect(await managerNotices(launched, manager.id, 'clarification_request')).toBe(0)

    const { runs } = await detailsOf(launched, handoffId)
    const implementationId = runs[0].destinationConversationId!
    const inspection = await launched.api<{ question: { id: string } | null }>({
      path: `/api/agent-conversations/${implementationId}`,
    })
    expect(inspection.question).not.toBeNull()
    const forged = await fetch(
      `${launched.serverUrl}/api/agent-conversations/${implementationId}/questions/${inspection.question!.id}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ answers: [{ id: 'native', selected: ['No'] }] }),
      },
    )
    expect(forged.status).toBe(403)

    await openConversation(launched, implementationId)
    const question = launched.window.getByRole('group', {
      name: 'Should I back up the table first?',
    })
    await expect(question).toBeVisible({ timeout: 15_000 })
    await question.getByRole('radio', { name: 'Yes' }).click()
    await shot(launched.window, 'p6-3-native-question-shared')
    await focusProjectWindow({ launched })
    await question.getByRole('button', { name: 'Send' }).click()
    await expect
      .poll(() => reportSummary(launched, handoffId), { timeout: 60_000 })
      .toContain('Yes')
    expect((await viewOf(launched, handoffId)).attentions).toEqual([])
  })
})

test.describe('provider requests with agent worktrees', () => {
  let launched: LaunchedApp

  test.beforeAll(async () => {
    launched = (
      await launchApp({
        files: {
          'agent-center.config.ts':
            "export default { features: { path: 'features' }, workspaces: { agentWorktrees: true } }\n",
        },
      })
    ).launched
    await connectClaude({ launched })
  })

  test.afterAll(async () => {
    await launched?.close()
  })

  test('a native question goes to the Manager, whose answer resumes the run', async () => {
    test.setTimeout(240_000)
    const { manager, initiativeId } = await authorizedManager(launched)
    const handoffId = await dispatch({
      launched,
      managerId: manager.id,
      initiativeId,
      title: 'Name the index',
      instructions:
        'Index the events table.\nnative-question:May I name the index events_by_time?',
    })
    await expect
      .poll(async () => (await viewOf(launched, handoffId)).clarifications.at(-1), {
        timeout: 60_000,
      })
      .toMatchObject({ status: 'awaiting_manager', source: 'runtime_question' })
    // A routine question waits on the Manager, not on the person.
    expect(await attentionCount(launched)).toBe(0)
    await expect
      .poll(() => managerNotices(launched, manager.id, 'clarification_request'), {
        timeout: 60_000,
      })
      .toBe(1)
    const { clarifications } = await launched.api<{
      clarifications: { id: string }[]
    }>({ path: `/api/handoffs/${handoffId}?evidence=1` })
    await managerTurn({
      launched,
      conversationId: manager.id,
      calls: [
        {
          tool: 'handoff_clarification_respond',
          args: { clarificationId: clarifications.at(-1)!.id, answer: 'Yes' },
        },
      ],
    })
    await expect
      .poll(() => reportSummary(launched, handoffId), { timeout: 60_000 })
      .toContain('Yes')
    expect((await detailsOf(launched, handoffId)).runs).toHaveLength(1)
    await openConversation(launched, manager.id)
    await shot(launched.window, 'p6-4-native-question-routed')
  })
})
