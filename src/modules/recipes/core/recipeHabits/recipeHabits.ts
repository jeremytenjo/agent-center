import { listRecipes } from '../listRecipes/listRecipes'
import { readRecipeState } from '../recipeState/recipeState'

const HABITS_LEAD =
  'The person switched on these ways of working in Agent Center Recipes. Follow them unless they say otherwise in this conversation:'

/**
 * The habits of the recipes that are on, in the wording the person switched
 * on, or null for none. Read on every turn, like the writing style, so
 * switching a recipe off stops its habit on the next message. A recipe whose
 * file is gone or no longer has a habit stops too.
 */
export async function readRecipeHabits(props: {
  root: string
}): Promise<{ prompt: string | null }> {
  const [{ state }, { recipes }] = await Promise.all([
    readRecipeState(props).catch(() => ({ state: null })),
    listRecipes(props),
  ])
  if (!state) return { prompt: null }
  const parts = recipes
    .filter((recipe) => recipe.habit)
    .sort((left, right) => left.id.localeCompare(right.id))
    .flatMap((recipe) => {
      const install = state.recipes[recipe.id]
      return install?.on && install.habit
        ? [`${install.habit.name}:\n${install.habit.text}`]
        : []
    })
  return { prompt: parts.length ? `${HABITS_LEAD}\n\n${parts.join('\n\n')}` : null }
}
