import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

import { withLocalStoreLock } from '../../../../core/agents/notifications/notifications'
import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import {
  recipeStateFileSchema,
  type RecipeRunRecord,
  type RecipeStateFile,
} from '../../../../schemas/recipe.schema'
import { recipeStateFile } from '../recipePaths/recipePaths'

/** Runs older than this drop off the history. */
const MAX_RUNS = 1_000

export const emptyRecipeState = (): RecipeStateFile => ({
  schemaVersion: 1,
  recipes: {},
  schedules: {},
  runs: [],
})

/** The project's recipe state; a missing file is an empty state. */
export async function readRecipeState(props: {
  root: string
}): Promise<{ state: RecipeStateFile }> {
  const { file } = recipeStateFile(props)
  const text = await readFile(file, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null
    throw error
  })
  if (text === null) return { state: emptyRecipeState() }
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: `${file} is not valid JSON. Fix or delete it to reset recipes.`,
    })
  }
  const parsed = recipeStateFileSchema.safeParse(value)
  if (!parsed.success)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: `${file} is not a valid recipe state file. Fix or delete it to reset recipes.`,
    })
  return { state: parsed.data }
}

/**
 * Changes the recipe state under the project's local store lock and writes it
 * atomically, so a window and a windowless server can't both fire one
 * schedule.
 */
export async function mutateRecipeState<T>(props: {
  root: string
  mutate: (state: RecipeStateFile) => T
}): Promise<{ state: RecipeStateFile; result: T }> {
  return withLocalStoreLock({
    root: props.root,
    name: 'recipes',
    run: async () => {
      const { state } = await readRecipeState({ root: props.root })
      const result = props.mutate(state)
      state.runs = state.runs.slice(-MAX_RUNS)
      const valid = recipeStateFileSchema.parse(state)
      const { file } = recipeStateFile({ root: props.root })
      await mkdir(dirname(file), { recursive: true, mode: 0o700 })
      const temporary = `${file}.${randomUUID()}.tmp`
      await writeFile(temporary, `${JSON.stringify(valid, null, 2)}\n`, { mode: 0o600 })
      await rename(temporary, file)
      return { state: valid, result }
    },
  })
}

export function recordRecipeRun(props: {
  state: RecipeStateFile
  run: RecipeRunRecord
}): void {
  props.state.runs.push(props.run)
}

/** The key a schedule's timing is kept under. */
export function scheduleKey(props: { recipeId: string; scheduleId: string }): {
  key: string
} {
  return { key: `${props.recipeId}:${props.scheduleId}` }
}
