import { mkdir } from 'node:fs/promises'

import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import type {
  Recipe,
  RecipeInstall,
  RecipeSchedule,
} from '../../../../schemas/recipe.schema'
import { findRecipe, listRecipes } from '../listRecipes/listRecipes'
import { isHabitOnlyRecipe } from '../parseRecipe/parseRecipe'
import { recipeWorkFolder } from '../recipePaths/recipePaths'
import {
  nextScheduleRun,
  planRecipeSchedules,
  readRecipeSchedules,
  type RecipeScheduleStep,
} from '../recipeSchedules/recipeSchedules'
import {
  mutateRecipeState,
  readRecipeState,
  recordRecipeRun,
  scheduleKey,
} from '../recipeState/recipeState'

/** The habit text agents get, as the person saw it when switching the recipe on. */
export type SeenHabit = { name?: string; habit?: string }

async function requireRecipe(props: {
  root: string
  id: string
}): Promise<{ recipe: Recipe }> {
  const { recipe } = await findRecipe(props)
  if (!recipe)
    throw new AgentCenterError({
      code: ERROR_CODES.selectionNotFound,
      message: `There is no recipe ${props.id} in this project.`,
    })
  return { recipe }
}

/**
 * Switching a habit on is agreeing to its words, so the caller sends the
 * wording it showed. The file is read again here, so a recipe edited between
 * the look and the click is refused instead of switched on unseen.
 */
function assertSeenHabit(props: { recipe: Recipe; seen: SeenHabit | undefined }): void {
  if (!props.recipe.habit) return
  if (props.seen?.habit === props.recipe.habit && props.seen.name === props.recipe.name)
    return
  throw new AgentCenterError({
    code: ERROR_CODES.invalidArguments,
    message:
      "This recipe's habit isn't the wording you were shown: it has just changed. Look at it again, then switch it on.",
  })
}

const habitOf = (recipe: Recipe): RecipeInstall['habit'] =>
  recipe.habit ? { name: recipe.name, text: recipe.habit } : undefined

/**
 * Adds a recipe to the project. A habit-only recipe is on at once; any other
 * needs a setup conversation, which the caller starts and then links with
 * `linkRecipeSetupConversation`. Returns whether setup is needed.
 */
export async function addRecipe(props: {
  root: string
  id: string
  seen?: SeenHabit
  now?: Date
}): Promise<{ recipe: Recipe; needsSetup: boolean; workFolder: string }> {
  const { recipe } = await requireRecipe(props)
  assertSeenHabit({ recipe, seen: props.seen })
  const now = (props.now ?? new Date()).toISOString()
  const needsSetup = !isHabitOnlyRecipe({ recipe })
  const { folder } = recipeWorkFolder({ root: props.root, id: recipe.id })
  if (needsSetup) await mkdir(folder, { recursive: true, mode: 0o700 })
  await mutateRecipeState({
    root: props.root,
    mutate: (state) => {
      if (state.recipes[recipe.id])
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: `${recipe.name} is already added.`,
        })
      const habit = habitOf(recipe)
      state.recipes[recipe.id] = {
        on: true,
        addedAt: now,
        onSince: now,
        ...(habit ? { habit } : {}),
      }
    },
  })
  return { recipe, needsSetup, workFolder: folder }
}

/** Remembers the conversation that sets the recipe up, so its card can open it. */
export async function linkRecipeSetupConversation(props: {
  root: string
  id: string
  conversationId: string
}): Promise<void> {
  await mutateRecipeState({
    root: props.root,
    mutate: (state) => {
      const install = state.recipes[props.id]
      if (install) install.setupConversationId = props.conversationId
    },
  })
}

/**
 * Switches an added recipe on or off. Off pauses its schedules and stops its
 * habit; on resumes them from now, without catching up what was missed.
 */
export async function setRecipeOn(props: {
  root: string
  id: string
  on: boolean
  seen?: SeenHabit
  now?: Date
}): Promise<void> {
  const { recipe } = await requireRecipe(props)
  if (props.on) assertSeenHabit({ recipe, seen: props.seen })
  const now = (props.now ?? new Date()).toISOString()
  await mutateRecipeState({
    root: props.root,
    mutate: (state) => {
      const install = state.recipes[recipe.id]
      if (!install)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: `${recipe.name} isn't added yet.`,
        })
      install.on = props.on
      if (props.on) {
        install.onSince = now
        const habit = habitOf(recipe)
        if (habit) install.habit = habit
        else delete install.habit
      }
    },
  })
}

/**
 * Removes a recipe from the project: its schedules stop and its habit goes.
 * The work folder and past runs stay, so adding it again keeps its memory.
 */
export async function removeRecipe(props: { root: string; id: string }): Promise<void> {
  await mutateRecipeState({
    root: props.root,
    mutate: (state) => {
      delete state.recipes[props.id]
      Object.keys(state.schedules)
        .filter((key) => key.startsWith(`${props.id}:`))
        .forEach((key) => delete state.schedules[key])
    },
  })
}

export type DueRecipeRun = {
  recipe: Recipe
  schedule: RecipeSchedule
  dueAt: string
  workFolder: string
}

/** Each on recipe's schedules, read from its work folder. */
async function onRecipeSchedules(props: {
  root: string
}): Promise<{ recipe: Recipe; schedules: RecipeSchedule[] }[]> {
  const { state } = await readRecipeState(props)
  const { recipes } = await listRecipes(props)
  const on = recipes.filter((recipe) => state.recipes[recipe.id]?.on)
  return Promise.all(
    on.map(async (recipe) => ({
      recipe,
      schedules: (await readRecipeSchedules({ root: props.root, id: recipe.id }))
        .schedules,
    })),
  )
}

/**
 * Whether any schedule is due now, without claiming it, whether the project
 * has any running schedule at all, and its next run. The desktop scheduler
 * asks this every tick, so it only reads files.
 */
export async function peekRecipeSchedules(props: { root: string; now?: Date }): Promise<{
  due: boolean
  active: boolean
  next?: { at: string; recipeName: string }
}> {
  const now = props.now ?? new Date()
  const { state } = await readRecipeState(props)
  const all = await onRecipeSchedules(props)
  const due = all.some(
    ({ recipe, schedules }) =>
      planRecipeSchedules({ recipeId: recipe.id, schedules, state, now }).steps.length >
      0,
  )
  const next = all
    .flatMap(({ recipe, schedules }) =>
      schedules.flatMap((schedule) => {
        const { at } = nextScheduleRun({ recipeId: recipe.id, schedule, state, now })
        return at ? [{ at, recipeName: recipe.name }] : []
      }),
    )
    .sort((left, right) => left.at.getTime() - right.at.getTime())[0]
  return {
    due,
    active: all.some(({ schedules }) => schedules.length > 0),
    ...(next ? { next: { at: next.at.toISOString(), recipeName: next.recipeName } } : {}),
  }
}

/**
 * Claims the runs due now: under the state lock, each due schedule's last
 * run moves to now, so a second caller finds nothing to fire. Runs due too
 * long ago are recorded as skipped. The caller starts a conversation for each
 * returned run and records it with `recordRecipeRunStarted`.
 */
export async function claimDueRecipeRuns(props: {
  root: string
  now?: Date
}): Promise<{ runs: DueRecipeRun[]; skipped: number }> {
  const now = props.now ?? new Date()
  const all = await onRecipeSchedules(props)
  const { result } = await mutateRecipeState({
    root: props.root,
    mutate: (state) => {
      const steps: (RecipeScheduleStep & { recipe: Recipe })[] = all.flatMap(
        ({ recipe, schedules }) =>
          planRecipeSchedules({ recipeId: recipe.id, schedules, state, now }).steps.map(
            (step) => ({ ...step, recipe }),
          ),
      )
      steps.forEach((step) => {
        state.schedules[
          scheduleKey({ recipeId: step.recipeId, scheduleId: step.schedule.id }).key
        ] = { lastRunAt: now.toISOString() }
        if (step.kind === 'skip')
          recordRecipeRun({
            state,
            run: {
              recipeId: step.recipeId,
              scheduleId: step.schedule.id,
              at: step.dueAt,
              outcome: 'skipped',
            },
          })
      })
      return {
        fire: steps.filter((step) => step.kind === 'fire'),
        skipped: steps.filter((step) => step.kind === 'skip').length,
      }
    },
  })
  return {
    runs: result.fire.map((step) => ({
      recipe: step.recipe,
      schedule: step.schedule,
      dueAt: step.dueAt,
      workFolder: recipeWorkFolder({ root: props.root, id: step.recipe.id }).folder,
    })),
    skipped: result.skipped,
  }
}

/** Records a run's conversation, so the recipe counts it. */
export async function recordRecipeRunStarted(props: {
  root: string
  recipeId: string
  scheduleId?: string
  conversationId: string
  now?: Date
}): Promise<void> {
  await mutateRecipeState({
    root: props.root,
    mutate: (state) =>
      recordRecipeRun({
        state,
        run: {
          recipeId: props.recipeId,
          ...(props.scheduleId ? { scheduleId: props.scheduleId } : {}),
          conversationId: props.conversationId,
          at: (props.now ?? new Date()).toISOString(),
          outcome: 'started',
        },
      }),
  })
}

/** Records a scheduled run that failed to start, so it appears in run history. */
export async function recordRecipeRunFailed(props: {
  root: string
  recipeId: string
  scheduleId?: string
  error: string
  now?: Date
}): Promise<void> {
  await mutateRecipeState({
    root: props.root,
    mutate: (state) =>
      recordRecipeRun({
        state,
        run: {
          recipeId: props.recipeId,
          ...(props.scheduleId ? { scheduleId: props.scheduleId } : {}),
          at: (props.now ?? new Date()).toISOString(),
          outcome: 'failed',
          error: props.error.slice(0, 500),
        },
      }),
  })
}
