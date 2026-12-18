import { relative } from 'node:path'

import type { AgentConversationSummary } from '../../../../core/agents/agentConversations/agentConversations'
import type {
  Recipe,
  RecipeDetail,
  RecipeRunView,
  RecipeState,
  RecipeStateFile,
  RecipeSummary,
} from '../../../../schemas/recipe.schema'
import { listRecipes, type RecipeReadError } from '../listRecipes/listRecipes'
import { isHabitOnlyRecipe } from '../parseRecipe/parseRecipe'
import { recipeWorkFolder } from '../recipePaths/recipePaths'
import { nextScheduleRun, readRecipeSchedules } from '../recipeSchedules/recipeSchedules'
import { readRecipeState, scheduleKey } from '../recipeState/recipeState'

const DAY_MS = 24 * 60 * 60_000
const stateOrder: Record<RecipeState, number> = { on: 0, settingUp: 1, off: 2, add: 3 }

type Schedules = Awaited<ReturnType<typeof readRecipeSchedules>>

function recipeState(props: {
  recipe: Recipe
  state: RecipeStateFile
  schedules: Schedules
}): RecipeState {
  const install = props.state.recipes[props.recipe.id]
  if (!install) return 'add'
  if (!install.on) return 'off'
  const needsSchedule = !isHabitOnlyRecipe({ recipe: props.recipe })
  return needsSchedule && (!props.schedules.schedules.length || props.schedules.problem)
    ? 'settingUp'
    : 'on'
}

function summarize(props: {
  recipe: Recipe
  state: RecipeStateFile
  schedules: Schedules
  conversations: Map<string, AgentConversationSummary>
  now: Date
}): RecipeSummary {
  const { recipe, state, now } = props
  const install = state.recipes[recipe.id]
  const since = now.getTime() - 30 * DAY_MS
  const recent = state.runs.filter(
    (run) =>
      run.recipeId === recipe.id &&
      run.outcome === 'started' &&
      new Date(run.at).getTime() >= since,
  )
  const current = recipeState(props)
  const nextRunAt =
    current === 'on'
      ? props.schedules.schedules
          .map(
            (schedule) =>
              nextScheduleRun({ recipeId: recipe.id, schedule, state, now }).at,
          )
          .filter((at): at is Date => Boolean(at))
          .sort((left, right) => left.getTime() - right.getTime())[0]
      : undefined
  return {
    id: recipe.id,
    name: recipe.name,
    icon: recipe.icon,
    description: recipe.description,
    ...(recipe.by ? { by: recipe.by } : {}),
    ...(recipe.when ? { when: recipe.when } : {}),
    ...(recipe.color ? { color: recipe.color } : {}),
    source: recipe.source,
    ...(recipe.overridesBuiltIn ? { overridesBuiltIn: true } : {}),
    state: current,
    kind: isHabitOnlyRecipe({ recipe }) ? 'habit' : 'scheduled',
    ...(recipe.habit ? { habit: recipe.habit } : {}),
    ...(install && recipe.habit && install.habit?.text !== recipe.habit
      ? { habitChanged: true }
      : {}),
    ...(install?.setupConversationId
      ? { setupConversationId: install.setupConversationId }
      : {}),
    runsIn30Days: recent.length,
    neededYouIn30Days: recent.filter(
      (run) => run.conversationId && props.conversations.get(run.conversationId)?.unread,
    ).length,
    ...(nextRunAt ? { nextRunAt: nextRunAt.toISOString() } : {}),
    ...(install && props.schedules.problem ? { problem: props.schedules.problem } : {}),
  }
}

async function loadAll(props: { root: string }) {
  const [{ recipes, errors }, { state }] = await Promise.all([
    listRecipes(props),
    readRecipeState(props),
  ])
  const schedules = new Map(
    await Promise.all(
      recipes.map(
        async (recipe) =>
          [
            recipe.id,
            await readRecipeSchedules({ root: props.root, id: recipe.id }),
          ] as const,
      ),
    ),
  )
  return { recipes, errors, state, schedules }
}

const byId = (conversations: AgentConversationSummary[]) =>
  new Map(conversations.map((conversation) => [conversation.id, conversation]))

/** Every recipe the project sees, on first, then setting up, off, and not added. */
export async function listRecipeSummaries(props: {
  root: string
  conversations: AgentConversationSummary[]
  now?: Date
}): Promise<{ recipes: RecipeSummary[]; errors: RecipeReadError[] }> {
  const now = props.now ?? new Date()
  const { recipes, errors, state, schedules } = await loadAll(props)
  const conversations = byId(props.conversations)
  const summaries = recipes
    .map((recipe) =>
      summarize({
        recipe,
        state,
        schedules: schedules.get(recipe.id) ?? { schedules: [], found: false },
        conversations,
        now,
      }),
    )
    .sort(
      (left, right) =>
        stateOrder[left.state] - stateOrder[right.state] ||
        left.name.localeCompare(right.name),
    )
  return { recipes: summaries, errors }
}

/** One recipe with its about text, examples, schedules and recent runs. */
export async function readRecipeDetail(props: {
  root: string
  id: string
  conversations: AgentConversationSummary[]
  now?: Date
}): Promise<{ recipe: RecipeDetail | null }> {
  const now = props.now ?? new Date()
  const { recipes, state, schedules } = await loadAll(props)
  const recipe = recipes.find((candidate) => candidate.id === props.id)
  if (!recipe) return { recipe: null }
  const conversations = byId(props.conversations)
  const own = schedules.get(recipe.id) ?? { schedules: [], found: false }
  const summary = summarize({ recipe, state, schedules: own, conversations, now })
  const install = state.recipes[recipe.id]
  const runs: RecipeRunView[] = state.runs
    .filter((run) => run.recipeId === recipe.id)
    .slice(-30)
    .reverse()
    .map((run) => {
      const conversation = run.conversationId
        ? conversations.get(run.conversationId)
        : undefined
      return {
        ...(run.conversationId ? { conversationId: run.conversationId } : {}),
        title:
          run.outcome === 'skipped'
            ? 'Skipped while Agent Center was closed'
            : run.outcome === 'failed'
              ? run.error
                ? `Failed: ${run.error}`
                : 'Failed to start'
              : (conversation?.title ?? recipe.name),
        at: run.at,
        outcome: run.outcome,
        ...(run.error ? { error: run.error } : {}),
        needsYou: Boolean(conversation?.unread),
        working: Boolean(conversation?.workingSince),
      }
    })
  return {
    recipe: {
      ...summary,
      ...(recipe.about ? { about: recipe.about } : {}),
      adds: recipe.adds,
      examples: recipe.examples,
      ...(install?.habit && install.habit.text !== recipe.habit
        ? { habitSwitchedOn: install.habit.text }
        : {}),
      ...(recipe.file ? { file: recipe.file } : {}),
      ...(install && !isHabitOnlyRecipe({ recipe })
        ? {
            workFolder: relative(
              props.root,
              recipeWorkFolder({ root: props.root, id: recipe.id }).folder,
            ),
          }
        : {}),
      schedules: own.schedules.map((schedule) => {
        const last =
          state.schedules[
            scheduleKey({ recipeId: recipe.id, scheduleId: schedule.id }).key
          ]?.lastRunAt
        const next =
          summary.state === 'on'
            ? nextScheduleRun({ recipeId: recipe.id, schedule, state, now }).at
            : null
        return {
          ...schedule,
          paused: summary.state !== 'on',
          ...(next ? { nextRunAt: next.toISOString() } : {}),
          ...(last ? { lastRunAt: last } : {}),
        }
      }),
      runs,
    },
  }
}
