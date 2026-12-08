import { runTransaction } from '../../../../core/database/runTransaction/runTransaction'
import {
  handoffReportInputSchema,
  type Handoff,
  type HandoffReport,
  type HandoffRevision,
  type HandoffRun,
  type Initiative,
  type InitiativeScopeVersion,
} from '../../../../schemas/handoff.schema'
import {
  conflict,
  invalidTransition,
  newId,
  notFound,
  now,
  openHandoffStore,
  parseInput,
  readHandoffRow,
  readInitiativeRow,
  readScopeVersionRow,
  recordEvent,
  toRevision,
  toRun,
  type HandoffStore,
  type Row,
} from '../utils/handoffStore'

const toReport = (row: Row): HandoffReport => ({
  ...(JSON.parse(String(row.report_json)) as Omit<
    HandoffReport,
    | 'id'
    | 'initiativeId'
    | 'handoffId'
    | 'revision'
    | 'runId'
    | 'conversationId'
    | 'submittedAt'
  >),
  id: String(row.id),
  initiativeId: String(row.initiative_id),
  handoffId: String(row.handoff_id),
  revision: Number(row.revision),
  runId: String(row.run_id),
  conversationId: String(row.conversation_id),
  submittedAt: String(row.submitted_at),
})

/** The report submitted for one run, if any. */
export function readRunReport(props: { store: HandoffStore; runId: string }): {
  report: HandoffReport | null
} {
  const row = props.store.database
    .prepare('SELECT * FROM handoff_reports WHERE run_id = ? AND project_id = ?')
    .get(props.runId, props.store.projectId) as Row | undefined
  return { report: row ? toReport(row) : null }
}

export async function getRunReport(props: {
  root: string
  runId: string
}): Promise<{ report: HandoffReport | null }> {
  const { store } = await openHandoffStore({ root: props.root })
  return readRunReport({ store, runId: props.runId })
}

/** The run the calling implementation conversation is executing right now. */
function readCallerRun(props: {
  store: HandoffStore
  conversationId: string
}): HandoffRun | null {
  const row = props.store.database
    .prepare(
      "SELECT * FROM handoff_runs WHERE project_id = ? AND destination_conversation_id = ? AND status IN ('reserved', 'running') ORDER BY created_at DESC LIMIT 1",
    )
    .get(props.store.projectId, props.conversationId) as Row | undefined
  return row ? toRun(row) : null
}

export type HandoffAssignmentView = {
  run: HandoffRun
  handoff: Handoff
  revision: HandoffRevision
  initiative: Pick<Initiative, 'id' | 'title' | 'objective' | 'status'>
  scope: Omit<InitiativeScopeVersion, 'createdBy' | 'limits'>
  report: HandoffReport | null
}

/**
 * The handoff the calling implementation conversation is assigned right now.
 * The caller is identified by its runtime credential, never by an argument,
 * so a conversation only ever sees its own assignment.
 */
export async function getCallerAssignment(props: {
  root: string
  callerConversationId: string
}): Promise<{ assignment: HandoffAssignmentView | null }> {
  const { store } = await openHandoffStore({ root: props.root })
  const run = readCallerRun({ store, conversationId: props.callerConversationId })
  if (!run) return { assignment: null }
  const handoff = readHandoffRow({ store, handoffId: run.handoffId })
  const initiative = readInitiativeRow({ store, initiativeId: run.initiativeId })
  const {
    createdBy: _createdBy,
    limits: _limits,
    ...scope
  } = readScopeVersionRow({
    store,
    initiativeId: run.initiativeId,
    version: run.scopeVersion,
  })
  const revision = toRevision(
    store.database
      .prepare('SELECT * FROM handoff_revisions WHERE handoff_id = ? AND revision = ?')
      .get(run.handoffId, run.revision) as Row,
  )
  return {
    assignment: {
      run,
      handoff,
      revision,
      initiative: {
        id: initiative.id,
        title: initiative.title,
        objective: initiative.objective,
        status: initiative.status,
      },
      scope,
      report: readRunReport({ store, runId: run.id }).report,
    },
  }
}

/** Whether the run's instructions were sent to its conversation. */
const instructionsSent = (props: { store: HandoffStore; runId: string }): boolean =>
  Boolean(
    props.store.database
      .prepare(
        "SELECT 1 FROM handoff_deliveries WHERE run_id = ? AND purpose IN ('implementation_instructions', 'revision_instructions') AND (submitted_at IS NOT NULL OR status = 'delivered') LIMIT 1",
      )
      .get(props.runId),
  )

const sameReport = (left: unknown, right: unknown): boolean =>
  JSON.stringify(left) === JSON.stringify(right)

/**
 * The implementation agent's structured report for the run it is executing.
 * Only the run's own destination can submit, only while the run is running
 * (or its instructions are already on their way: a fast agent can report
 * before the runtime records the turn as started), and only once: the same report again is acknowledged, a different one is
 * refused instead of overwriting the first. The run itself finishes when its
 * turn ends, so the report never ends the runtime turn early.
 */
export async function submitHandoffReport(props: {
  root: string
  callerConversationId: string
  runId?: string
  input: unknown
}): Promise<{ report: HandoffReport; duplicate: boolean }> {
  const content = parseInput({ schema: handoffReportInputSchema, value: props.input })
  const { store } = await openHandoffStore({ root: props.root })
  const at = now()
  const id = newId()
  const { result } = runTransaction({
    database: store.database,
    run: (): { reportId: string; duplicate: boolean } => {
      const run = props.runId
        ? (() => {
            const row = store.database
              .prepare('SELECT * FROM handoff_runs WHERE id = ? AND project_id = ?')
              .get(props.runId, store.projectId) as Row | undefined
            return row ? toRun(row) : null
          })()
        : readCallerRun({ store, conversationId: props.callerConversationId })
      if (!run || run.destinationConversationId !== props.callerConversationId)
        throw notFound('This conversation has no handoff run to report on.')
      const existing = readRunReport({ store, runId: run.id }).report
      if (existing) {
        const {
          id: _i,
          initiativeId: _n,
          handoffId: _h,
          revision: _r,
          runId: _u,
          conversationId: _c,
          submittedAt: _s,
          ...stored
        } = existing
        if (!sameReport(stored, content))
          throw conflict(
            'A report was already submitted for this run. Reports are final; describe any later change in your reply instead.',
          )
        return { reportId: existing.id, duplicate: true }
      }
      if (!(run.status === 'running' || instructionsSent({ store, runId: run.id })))
        throw invalidTransition(`A run in the ${run.status} state cannot take a report.`)
      store.database
        .prepare(
          `INSERT INTO handoff_reports (id, project_id, initiative_id, handoff_id, revision, run_id, conversation_id, outcome, report_json, submitted_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          store.projectId,
          run.initiativeId,
          run.handoffId,
          run.revision,
          run.id,
          props.callerConversationId,
          content.outcome,
          JSON.stringify(content),
          at,
        )
      recordEvent({
        store,
        initiativeId: run.initiativeId,
        handoffId: run.handoffId,
        runId: run.id,
        type: 'implementation_report_submitted',
        actor: { kind: 'conversation', conversationId: props.callerConversationId },
        occurredAt: at,
        revision: run.revision,
        details: { outcome: content.outcome, reportId: id },
      })
      return { reportId: id, duplicate: false }
    },
  })
  const row = store.database
    .prepare('SELECT * FROM handoff_reports WHERE id = ?')
    .get(result.reportId) as Row
  return { report: toReport(row), duplicate: result.duplicate }
}
