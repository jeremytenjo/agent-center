import { stubApi as mockApi, expectEveryRequestMocked } from './utils/stubApi'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { SWRConfig } from 'swr'

import { HandoffsPanel } from '../../src/modules/handoffs/ui/HandoffsPanel/HandoffsPanel'
import { openHandoffsPanel } from '../../src/modules/handoffs/lib/handoffsPanel/handoffsPanel'
import fixtures from './fixtures/handoffs.json'

const { ids } = fixtures
const baseResponses = fixtures.responses as Record<string, unknown>

const withCache = (node: React.ReactNode) => (
  <SWRConfig value={{ provider: () => new Map() }}>{node}</SWRConfig>
)

beforeEach(() => {
  localStorage.clear()
  window.location.hash = ''
  document.documentElement.classList.remove('dark')
})

afterEach(() => {
  vi.unstubAllGlobals()
})

test('Live Output renders agent plan, tool calls, terminal output, and pending question interaction', async () => {
  const detailPath = `/api/handoffs/${encodeURIComponent(ids.accepted)}?evidence=1`
  const view = structuredClone(baseResponses[detailPath]) as {
    runs: {
      id: string
      status: string
      destinationConversationId: string
      revision: number
    }[]
  }
  const run = view.runs[0]!
  run.status = 'running'

  const execPath = `/api/handoffs/${encodeURIComponent(ids.accepted)}/runs/${encodeURIComponent(run.id)}/execution`
  const answeredPayloads: unknown[] = []

  mockApi(async ({ url: input, init }) => {
    if (input === '/api/project/workspaces') return Response.json({ workspaces: [] })
    if (input === '/gateway/capabilities') return new Response('<!doctype html>')
    const path = String(input)
    if (init?.method === 'POST' && path.includes('/questions/q-1')) {
      answeredPayloads.push(JSON.parse(String(init.body)))
      return Response.json({ ok: true })
    }
    if (path === detailPath) return Response.json(view)
    if (path === execPath) {
      return Response.json({
        runId: run.id,
        handoffId: ids.accepted,
        revision: run.revision,
        attemptNumber: 1,
        status: 'running',
        destinationConversationId: run.destinationConversationId,
        conversationExists: true,
        conversationArchived: false,
        modelId: 'claude-sonnet-4',
        runtime: 'claude',
        workspaceBranch: 'ac/conversations/impl-1',
        baseCommitSha: 'abcdef1234567',
        headCommitSha: null,
        providerSessionId: 'sess-1',
        activitySessionId: null,
        providerTurnId: null,
        createdAt: new Date().toISOString(),
        startedAt: new Date().toISOString(),
        completedAt: null,
        failure: null,
        live: true,
        attribution: 'exact',
        attributionNote: null,
        progress: 'Running unit tests…',
        runtimeError: null,
        ownershipUncertain: false,
        plan: [
          { step: 'Create database index', status: 'completed' },
          { step: 'Run query benchmark', status: 'in_progress' },
        ],
        activities: [
          {
            id: 'cmd-1',
            type: 'commandExecution',
            command: 'npm test',
            exitCode: 0,
            status: 'completed',
            aggregatedOutput: 'ok 1 - index benchmark passed',
          },
          {
            id: 'tool-1',
            type: 'mcpToolCall',
            server: 'agent-center-handoffs',
            tool: 'handoff_get_assignment',
            status: 'completed',
            arguments: {},
            result: { ok: true },
          },
        ],
        turns: [
          {
            id: 'msg-1',
            role: 'agent',
            kind: 'response',
            text: 'Added the SQL index and running verification now.',
            createdAt: new Date().toISOString(),
          },
        ],
        question: {
          id: 'q-1',
          questions: [
            {
              id: 'scope-q',
              question: 'Should the index cover archived events?',
              options: [{ label: 'Yes, include archived' }, { label: 'No, active only' }],
            },
          ],
        },
        approval: null,
        snapshotCapturedAt: null,
        snapshotTruncated: false,
        missingEvidenceReason: null,
      })
    }
    if (path in baseResponses) return Response.json(baseResponses[path])
  })

  const screen = await render(withCache(<HandoffsPanel />))
  openHandoffsPanel({ handoffId: ids.accepted, tab: 'live' })

  const live = screen.getByTestId('handoff-live-output')
  await expect.element(live.getByTestId('handoff-live-plan')).toBeVisible()
  await expect.element(live.getByText('Create database index')).toBeVisible()
  await expect.element(live.getByTestId('handoff-live-activities')).toBeVisible()
  await expect.element(live.getByText('Command')).toBeVisible()
  await expect
    .element(live.getByText('agent-center-handoffs · handoff_get_assignment'))
    .toBeVisible()
  await expect.element(live.getByTestId('handoff-live-question')).toBeVisible()
  await expect
    .element(live.getByText('Should the index cover archived events?'))
    .toBeVisible()

  // Expand command activity to inspect terminal output and exit code
  await live.getByRole('button', { name: /Command/ }).click()
  await expect.element(live.getByText('ok 1 - index benchmark passed')).toBeVisible()
  await expect.element(live.getByText(/Exit 0/)).toBeVisible()
})

test('Artifacts tab renders provenance, lazy Git diff, test evidence, screenshots, and browser preview', async () => {
  const detailPath = `/api/handoffs/${encodeURIComponent(ids.accepted)}?evidence=1`
  const view = baseResponses[detailPath] as { runs: { id: string }[] }
  const runId = view.runs[0]!.id
  const artifactsPath = `/api/handoffs/${encodeURIComponent(ids.accepted)}/runs/${encodeURIComponent(runId)}/artifacts`
  const diffPath = `/api/handoffs/${encodeURIComponent(ids.accepted)}/runs/${encodeURIComponent(runId)}/diff?path=src%2Fdb%2Findexes.sql&source=turn_diff`

  const browserEvents: string[] = []
  window.addEventListener('workspace-open-browser-url', (event) => {
    event.preventDefault()
    browserEvents.push((event as CustomEvent<{ url: string }>).detail.url)
  })

  const fetch = mockApi(async ({ url: input }) => {
    if (input === '/gateway/capabilities') return new Response('<!doctype html>')
    const path = String(input)
    if (path === artifactsPath) {
      return Response.json({
        runId,
        handoffId: ids.accepted,
        revision: 1,
        attemptNumber: 1,
        status: 'completed',
        destinationConversationId: 'conv-1',
        conversationExists: true,
        workspace: {
          kind: 'worktree',
          workspaceId: 'worktree-1234',
          branch: 'ac/conversations/conv-1',
          exists: true,
          label: 'Isolated worktree (ac/conversations/conv-1)',
        },
        files: [
          {
            path: 'src/db/indexes.sql',
            changeType: 'added',
            addedLines: 3,
            removedLines: 0,
            provenance: ['runtime_observed', 'agent_reported'],
            diffSource: 'turn_diff',
            diffAvailable: true,
            fileExists: true,
            canOpenInEditor: true,
            openWorkspaceId: 'worktree-1234',
            validationNote: null,
          },
        ],
        gitDiff: {
          mode: 'turn_recorded',
          label: 'Execution-attributed turn diff recorded by Agent Center',
          baseCommitSha: '1111111',
          headCommitSha: '2222222',
          currentWorktreeAvailable: true,
          unavailableReason: null,
        },
        tests: {
          summary: {
            totalReported: 1,
            reportedPassed: 1,
            reportedFailed: 0,
            reportedNotRun: 0,
            runtimeCorrelated: 1,
          },
          items: [
            {
              command: 'npm test',
              reportedStatus: 'passed',
              details: 'All 4 index tests passed',
              provenance: 'agent_reported',
              runtimeEvidence: {
                command: 'npm test',
                exitCode: 0,
                status: 'completed',
                outputPreview: 'ok 1 - indexes',
                truncated: false,
                timestamp: new Date().toISOString(),
              },
            },
          ],
        },
        screenshots: [
          {
            id: 'shot-missing',
            label: 'dashboard.png',
            path: 'review/dashboard.png',
            sourceConversationId: 'conv-1',
            timestamp: new Date().toISOString(),
            description: 'Referenced in implementation report',
            provenance: 'agent_reported',
            available: false,
            unavailableReason:
              'Referenced file does not exist in the implementation workspace.',
            previewUrl: null,
            downloadUrl: null,
            canOpenInEditor: false,
            openWorkspaceId: null,
          },
        ],
        attachments: [],
        browserPreviews: [
          {
            id: 'prev-1',
            url: 'http://localhost:5174/',
            label: 'Local preview (localhost)',
            status: 'recorded_reference',
            provenance: 'agent_reported',
            note: 'Recorded local development URL',
          },
        ],
        otherArtifacts: [
          {
            id: 'bad-1',
            reference: 'javascript:alert(1)',
            provenance: 'agent_reported',
            validationStatus: 'unsafe_url',
            note: 'Unsupported URL scheme "javascript:" is blocked.',
          },
        ],
      })
    }
    if (path === diffPath) {
      return Response.json({
        runId,
        path: 'src/db/indexes.sql',
        source: 'turn_diff',
        label: 'Execution-attributed turn diff recorded by Agent Center',
        isCurrentWorktree: false,
        diff: '@@ -0,0 +1,2 @@\n+CREATE INDEX idx_events ON events(created_at);\n',
        truncated: false,
        unavailableReason: null,
      })
    }
    if (path in baseResponses) return Response.json(baseResponses[path])
  })

  const screen = await render(withCache(<HandoffsPanel />))
  openHandoffsPanel({ handoffId: ids.accepted, tab: 'artifacts' })

  const artifacts = screen.getByTestId('handoff-artifacts')
  await expect.element(artifacts.getByText('src/db/indexes.sql')).toBeVisible()
  await expect.element(artifacts.getByText('Runtime-observed').first()).toBeVisible()
  await expect.element(artifacts.getByText('Agent-reported').first()).toBeVisible()
  await expect.element(artifacts.getByText(/1 with runtime evidence/)).toBeVisible()
  await expect
    .element(
      artifacts.getByText(
        'Referenced file does not exist in the implementation workspace.',
      ),
    )
    .toBeVisible()
  await expect
    .element(artifacts.getByText('Unsupported URL scheme "javascript:" is blocked.'))
    .toBeVisible()

  // Lazy-load diff only after clicking Diff
  expect(fetch.mock.calls.some(([p]) => String(p) === diffPath)).toBe(false)
  await artifacts.getByRole('button', { name: 'Diff' }).click()
  await expect
    .element(artifacts.getByTestId('handoff-artifact-diff-viewer'))
    .toBeVisible()
  expect(fetch.mock.calls.some(([p]) => String(p) === diffPath)).toBe(true)

  // Open browser preview via existing workspace-open-browser-url event
  await artifacts.getByRole('button', { name: 'Open in Browser' }).click()
  expect(browserEvents).toEqual(['http://localhost:5174/'])
})

afterEach(expectEveryRequestMocked)
