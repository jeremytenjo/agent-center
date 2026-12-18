import { readdir, readFile } from 'node:fs/promises'
import { join, relative } from 'node:path'

import { recipeIdSchema, type Recipe } from '../../../../schemas/recipe.schema'
import { builtinRecipeFiles } from '../builtinRecipes/builtinRecipes'
import { parseRecipe } from '../parseRecipe/parseRecipe'
import { recipesDirectory } from '../recipePaths/recipePaths'

export type RecipeReadError = { file: string; message: string }

const message = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/** The project's own recipes, one folder each. A missing folder means none. */
async function readProjectRecipes(props: {
  root: string
}): Promise<{ recipes: Recipe[]; errors: RecipeReadError[] }> {
  const { directory } = recipesDirectory(props)
  const entries = await readdir(directory, { withFileTypes: true }).catch(() => [])
  const results = await Promise.all(
    entries
      .filter((entry) => entry.isDirectory())
      .map(async (entry) => {
        const path = join(directory, entry.name, 'RECIPE.md')
        const file = relative(props.root, path)
        if (!recipeIdSchema.safeParse(entry.name).success)
          return {
            error: {
              file,
              message: 'Name the folder in lowercase letters, digits and dashes.',
            },
          }
        const markdown = await readFile(path, 'utf8').catch(() => null)
        if (markdown === null) return {}
        try {
          return {
            recipe: parseRecipe({ id: entry.name, markdown, source: 'project', file })
              .recipe,
          }
        } catch (error) {
          return { error: { file, message: message(error) } }
        }
      }),
  )
  return {
    recipes: results.flatMap((result) => (result.recipe ? [result.recipe] : [])),
    errors: results.flatMap((result) => (result.error ? [result.error] : [])),
  }
}

/**
 * The recipes a project sees: the built-ins, then its own. A project recipe
 * with a built-in's id replaces it in that project.
 */
export async function listRecipes(props: {
  root: string
}): Promise<{ recipes: Recipe[]; errors: RecipeReadError[] }> {
  const builtIns = builtinRecipeFiles.map(
    (file) =>
      parseRecipe({ id: file.id, markdown: file.markdown, source: 'built-in' }).recipe,
  )
  const own = await readProjectRecipes(props)
  const ownById = new Map(own.recipes.map((recipe) => [recipe.id, recipe]))
  const builtInIds = new Set(builtIns.map((recipe) => recipe.id))
  const recipes = [
    ...builtIns.map((recipe) => {
      const override = ownById.get(recipe.id)
      return override ? { ...override, overridesBuiltIn: true } : recipe
    }),
    ...own.recipes.filter((recipe) => !builtInIds.has(recipe.id)),
  ]
  return { recipes, errors: own.errors }
}

/** One recipe by id, or null when the project has no such recipe. */
export async function findRecipe(props: {
  root: string
  id: string
}): Promise<{ recipe: Recipe | null }> {
  const { recipes } = await listRecipes({ root: props.root })
  return { recipe: recipes.find((recipe) => recipe.id === props.id) ?? null }
}
