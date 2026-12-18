import { join } from 'node:path'

/** Project recipes: `.agent-center/recipes/<id>/RECIPE.md`, local like custom agent types. */
export function recipesDirectory(props: { root: string }): { directory: string } {
  return { directory: join(props.root, '.agent-center', 'recipes') }
}

/** A recipe's own folder for its TASK.md, memory.md and schedules.json. */
export function recipeWorkFolder(props: { root: string; id: string }): {
  folder: string
} {
  return { folder: join(props.root, '.agent-center', 'recipe-work', props.id) }
}

/** What Agent Center keeps about added recipes, their schedules and runs. */
export function recipeStateFile(props: { root: string }): { file: string } {
  return { file: join(props.root, '.agent-center', 'recipes.json') }
}
