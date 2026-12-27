import { rm } from 'node:fs/promises'
import { join } from 'node:path'

import type {
  ScheduledAgentRun,
  ScheduledAgentSchedule,
  ScheduledAgentView,
} from '../../../../schemas/scheduledAgent.schema'
import {
  listScheduledAgentSchedules,
  nextScheduledAgentRun,
  planScheduledAgent,
  readScheduledAgentSchedule,
} from '../scheduledAgentSchedule/scheduledAgentSchedule'
import {
  mutateScheduledAgentState,
  readScheduledAgentState,
} from '../scheduledAgentState/scheduledAgentState'
import { scheduledAgentFolder } from '../scheduledAgentPaths/scheduledAgentPaths'

/** Run history shown in the schedule strip. */
const VIEW_RUNS = 5

/**
 * What every project has scheduled, read without starting a server. A project
 * whose state can't be read is left out rather than stopping the others.
 */
export async function peekScheduledAgents(props: {
  directories: string[]
  now?: Date
}): Promise<{ due: string[]; active: boolean; next?: { at: string } }> {
  const now = props.now ?? new Date()
  const projects = await Promise.all(
    props.directories.map(async (root) => {
      const { agents } = await listScheduledAgentSchedules({ root })
      if (!agents.length) return null
      const { state } = await readScheduledAgentState({ root }).catch(() => ({
        state: null,
      }))
      if (!state) return null
      const due = agents.some(
        (agent) => planScheduledAgent({ ...agent, state, now }).step !== null,
      )
      const next = agents
        .flatMap((agent) => nextScheduledAgentRun({ ...agent, state, now }).at ?? [])
        .sort((left, right) => left.getTime() - right.getTime())[0]
      return {
        root,
        due,
        active: agents.some((agent) => !state.agents[agent.id]?.paused),
        next,
      }
    }),
  )
  const found = projects.filter((item) => item !== null)
  const next = found
    .flatMap((item) => (item.next ? [item.next] : []))
    .sort((left, right) => left.getTime() - right.getTime())[0]
  return {
    due: found.filter((item) => item.due).map((item) => item.root),
    active: found.some((item) => item.active),
    ...(next ? { next: { at: next.toISOString() } } : {}),
  }
}

export type DueScheduledRun = { id: string; schedule: ScheduledAgentSchedule }

/**
 * Claims the runs due now under the state lock so a second caller finds
 * nothing to fire. Runs due too long ago are recorded as skipped.
 */
export async function claimDueScheduledRuns(props: {
  root: string
  now?: Date
}): Promise<{ runs: DueScheduledRun[]; skipped: number }> {
  const now = props.now ?? new Date()
  const { agents } = await listScheduledAgentSchedules(props)
  const { result } = await mutateScheduledAgentState({
    root: props.root,
    mutate: (state) => {
      const runs: DueScheduledRun[] = []
      let skipped = 0
      agents.forEach((agent) => {
        const { step } = planScheduledAgent({ ...agent, state, now })
        if (!step) return
        state.agents[agent.id] = { ...state.agents[agent.id], lastRunAt: step.dueAt }
        if (step.kind === 'fire') {
          runs.push({ id: agent.id, schedule: agent.schedule })
          return
        }
        skipped += 1
        state.runs.push({ agentId: agent.id, at: step.dueAt, outcome: 'skipped' })
      })
      return { runs, skipped }
    },
  })
  return result
}

/** Records a run that started or failed to start. */
export async function recordScheduledRun(props: {
  root: string
  run: ScheduledAgentRun
}): Promise<void> {
  await mutateScheduledAgentState({
    root: props.root,
    mutate: (state) => {
      state.runs.push(props.run)
    },
  })
}

/** Pauses or resumes. Resuming never catches up runs missed while paused. */
export async function setScheduledAgentPaused(props: {
  root: string
  id: string
  paused: boolean
  now?: Date
}): Promise<void> {
  const now = (props.now ?? new Date()).toISOString()
  await mutateScheduledAgentState({
    root: props.root,
    mutate: (state) => {
      const current = state.agents[props.id] ?? {}
      state.agents[props.id] = props.paused
        ? { ...current, paused: true }
        : { ...current, paused: false, countsFrom: now }
    },
  })
}

/**
 * Stops the schedule: deletes `schedule.json` and the pause state, and keeps
 * TASK.md, memory.md and the run history. The agent can schedule it again.
 */
export async function removeScheduledAgentSchedule(props: {
  root: string
  id: string
}): Promise<void> {
  await rm(join(scheduledAgentFolder(props).folder, 'schedule.json'), { force: true })
  await mutateScheduledAgentState({
    root: props.root,
    mutate: (state) => {
      delete state.agents[props.id]
    },
  })
}

/** The schedule strip of one Scheduled conversation. */
export async function readScheduledAgentView(props: {
  root: string
  id: string
  now?: Date
}): Promise<ScheduledAgentView> {
  const now = props.now ?? new Date()
  const [read, { state }] = await Promise.all([
    readScheduledAgentSchedule(props),
    readScheduledAgentState(props),
  ])
  const runs = state.runs
    .filter((run) => run.agentId === props.id)
    .slice(-VIEW_RUNS)
    .reverse()
  if (!read.found) return { id: props.id, state: 'waiting', runs }
  if (!('schedule' in read))
    return { id: props.id, state: 'invalid', problem: read.problem, runs }
  const paused = Boolean(state.agents[props.id]?.paused)
  const { at } = nextScheduledAgentRun({ id: props.id, ...read, state, now })
  return {
    id: props.id,
    state: paused ? 'paused' : 'on',
    schedule: read.schedule,
    ...(at ? { nextAt: at.toISOString() } : {}),
    runs,
  }
}
