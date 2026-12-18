import type { RecipeSummary } from '../../../../../schemas/recipe.schema'
import { formatNextRun } from '../../../core/formatNextRun/formatNextRun'

export { formatNextRun }

/** The footer line of a recipe card. */
export function recipeRunLine(props: { recipe: RecipeSummary }): { text: string } {
  const { recipe } = props
  if (recipe.problem) return { text: recipe.problem }
  if (recipe.state === 'settingUp') return { text: 'Setting up' }
  if (recipe.kind === 'habit')
    return { text: recipe.state === 'on' ? 'Habit · in every conversation' : 'Habit' }
  if (recipe.state === 'add' || recipe.state === 'off')
    return { text: recipe.when ?? 'Scheduled' }
  const runs = `${recipe.runsIn30Days} ${recipe.runsIn30Days === 1 ? 'run' : 'runs'} in 30 days`
  const needed = recipe.neededYouIn30Days
    ? ` · ${recipe.neededYouIn30Days} needed you`
    : ''
  if (recipe.runsIn30Days) return { text: runs + needed }
  return {
    text: recipe.nextRunAt
      ? `First run ${formatNextRun({ at: recipe.nextRunAt }).text.toLowerCase()}`
      : (recipe.when ?? 'Scheduled'),
  }
}
