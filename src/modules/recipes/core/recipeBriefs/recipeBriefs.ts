import type { Recipe, RecipeSchedule } from '../../../../schemas/recipe.schema'
import { DEFAULT_RUN_MESSAGE } from '../recipeSchedules/recipeSchedules'

const recipeSource = (props: { recipe: Recipe }): string =>
  props.recipe.file
    ? `Its file is ${props.recipe.file}; read it all first.`
    : 'It is built into Agent Center; its full text is below.'

/** The first message of the conversation that sets a recipe up. */
export function recipeSetupBrief(props: { recipe: Recipe; workFolder: string }): {
  message: string
} {
  const { recipe } = props
  return {
    message: [
      `Set up the recipe "${recipe.name}" for me. ${recipeSource({ recipe })} Then follow its "Setting it up" section.`,
      `Work in its folder, ${props.workFolder}: it holds the recipe's TASK.md, memory.md and schedules.json.`,
      'Write TASK.md there from the "Each run" section, adapted to my answers. Then write schedules.json so Agent Center runs it, and make one schedule unless the recipe says otherwise.',
      'Ask what you need in one short round, and keep anything personal out of the recipe file itself. Finish by telling me what you set up and when it first runs.',
      recipe.file ? '' : `---\n\n${recipe.markdown}`,
    ]
      .filter(Boolean)
      .join('\n\n'),
  }
}

/** The first message of one scheduled run. */
export function recipeRunMessage(props: {
  recipe: Recipe
  schedule?: RecipeSchedule
  workFolder: string
}): { message: string } {
  const ask = props.schedule?.message ?? DEFAULT_RUN_MESSAGE
  return {
    message: `${props.recipe.icon} ${props.recipe.name}: a run of this recipe. The folder is ${props.workFolder}.\n\n${ask}`,
  }
}

/** A run's conversation title, such as "Daily standup · Tue 17 Dec". */
export function recipeRunTitle(props: { recipe: Recipe; at: Date }): { title: string } {
  const day = props.at.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  })
  return { title: `${props.recipe.name} · ${day}` }
}
