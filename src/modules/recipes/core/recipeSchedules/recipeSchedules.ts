import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import {
  recipeSchedulesFileSchema,
  type RecipeSchedule,
  type RecipeStateFile,
} from '../../../../schemas/recipe.schema'
import { cronProblem, nextCronRun, previousCronRun } from '../nextCronRun/nextCronRun'
import { recipeWorkFolder } from '../recipePaths/recipePaths'
import { scheduleKey } from '../recipeState/recipeState'

/** The first message of a run when the schedule names none. */
export const DEFAULT_RUN_MESSAGE = 'Read TASK.md in this folder and do it.'

/** A run that came due more than this long ago is skipped, not caught up. */
export const CATCH_UP_MS = 12 * 60 * 60_000

/**
 * The schedules the setup agent declared in the recipe's work folder. A
 * missing file means setup hasn't made one yet; an invalid one is a problem
 * the recipe's card shows.
 */
export async function readRecipeSchedules(props: {
  root: string
  id: string
}): Promise<{ schedules: RecipeSchedule[]; found: boolean; problem?: string }> {
  const file = join(recipeWorkFolder(props).folder, 'schedules.json')
  const text = await readFile(file, 'utf8').catch(() => null)
  if (text === null) return { schedules: [], found: false }
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return { schedules: [], found: true, problem: 'schedules.json is not valid JSON.' }
  }
  const parsed = recipeSchedulesFileSchema.safeParse(value)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    return {
      schedules: [],
      found: true,
      problem: `schedules.json ${issue?.path.join('.') || ''}: ${issue?.message ?? 'is invalid'}.`,
    }
  }
  const invalid = parsed.data.schedules
    .map((schedule) => ({
      schedule,
      problem: cronProblem({ cron: schedule.cron }).problem,
    }))
    .find((item) => item.problem)
  if (invalid)
    return {
      schedules: [],
      found: true,
      problem: `Schedule ${invalid.schedule.id}: ${invalid.problem}`,
    }
  return { schedules: parsed.data.schedules, found: true }
}

export type RecipeScheduleStep =
  | { kind: 'fire'; recipeId: string; schedule: RecipeSchedule; dueAt: string }
  | { kind: 'skip'; recipeId: string; schedule: RecipeSchedule; dueAt: string }

/** A schedule counts from its last run, and never from before the recipe was switched on. */
function countsFrom(props: {
  recipeId: string
  schedule: RecipeSchedule
  state: RecipeStateFile
}): { after: Date | null } {
  const install = props.state.recipes[props.recipeId]
  if (!install) return { after: null }
  const last =
    props.state.schedules[
      scheduleKey({ recipeId: props.recipeId, scheduleId: props.schedule.id }).key
    ]?.lastRunAt
  const onSince = new Date(install.onSince)
  return { after: last && new Date(last) > onSince ? new Date(last) : onSince }
}

/**
 * What the scheduler does now for one recipe's schedules: a run due within
 * the catch-up window fires once, an older one is skipped. Pure: the caller
 * applies the steps under the state lock.
 */
export function planRecipeSchedules(props: {
  recipeId: string
  schedules: RecipeSchedule[]
  state: RecipeStateFile
  now: Date
}): { steps: RecipeScheduleStep[] } {
  const install = props.state.recipes[props.recipeId]
  if (!install?.on) return { steps: [] }
  const steps = props.schedules.flatMap((schedule): RecipeScheduleStep[] => {
    const { after } = countsFrom({
      recipeId: props.recipeId,
      schedule,
      state: props.state,
    })
    if (!after) return []
    const { at: first } = nextCronRun({ cron: schedule.cron, after })
    if (!first || first.getTime() > props.now.getTime()) return []
    const { at: latest } = previousCronRun({ cron: schedule.cron, atOrBefore: props.now })
    const due = latest && latest.getTime() >= first.getTime() ? latest : first
    if (props.now.getTime() - due.getTime() > CATCH_UP_MS)
      return [
        { kind: 'skip', recipeId: props.recipeId, schedule, dueAt: due.toISOString() },
      ]
    const missedEarlier =
      due.getTime() > first.getTime() &&
      props.now.getTime() - first.getTime() > CATCH_UP_MS
        ? [
            {
              kind: 'skip' as const,
              recipeId: props.recipeId,
              schedule,
              dueAt: first.toISOString(),
            },
          ]
        : []
    return [
      ...missedEarlier,
      { kind: 'fire', recipeId: props.recipeId, schedule, dueAt: due.toISOString() },
    ]
  })
  return { steps }
}

/** When a schedule runs next, given what has already run. */
export function nextScheduleRun(props: {
  recipeId: string
  schedule: RecipeSchedule
  state: RecipeStateFile
  now: Date
}): { at: Date | null } {
  const { after } = countsFrom(props)
  return nextCronRun({
    cron: props.schedule.cron,
    after: after && after > props.now ? after : props.now,
  })
}
