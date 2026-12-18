import type { RecipeSummary } from '../../../../schemas/recipe.schema'
import { cn } from '../../../../lib/utils'
import { Button } from '../../../../components/ui/button'
import { Card } from '../../../../components/ui/card'
import { Switch } from '../../../../components/ui/switch'
import { recipeRunLine } from '../utils/recipeRunLine/recipeRunLine'

/**
 * One recipe in the grid: a header in its colour with its icon, the name and
 * switch, its description and how it has been running. A recipe that isn't
 * added yet shows Add, which opens its page so the person sees what it sets
 * up first.
 */
export function RecipeCard(props: {
  recipe: RecipeSummary
  busy: boolean
  onOpen: () => void
  onToggle: (on: boolean) => void
}) {
  const { recipe } = props
  const added = recipe.state !== 'add'
  return (
    <Card className='gap-0 py-0 transition-colors hover:ring-foreground/20 motion-reduce:transition-none'>
      <button
        type='button'
        onClick={props.onOpen}
        aria-label={`Open ${recipe.name}`}
        className='relative h-20 w-full shrink-0 bg-muted text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50'
        style={recipe.color ? { backgroundColor: recipe.color } : undefined}
      >
        <span
          aria-hidden='true'
          className='absolute -bottom-5 left-4 flex size-11 items-center justify-center rounded-lg bg-card text-xl shadow-sm ring-1 ring-foreground/10'
        >
          {recipe.icon}
        </span>
      </button>
      <div className='flex flex-1 flex-col gap-2 px-4 pt-8 pb-4'>
        <div className='flex items-center justify-between gap-3'>
          <button
            type='button'
            onClick={props.onOpen}
            className='min-w-0 truncate text-left text-base font-medium outline-none hover:underline focus-visible:underline'
          >
            {recipe.name}
          </button>
          {added ? (
            <Switch
              checked={recipe.state === 'on' || recipe.state === 'settingUp'}
              disabled={props.busy}
              onCheckedChange={(on) => {
                if (on && recipe.habitChanged) {
                  props.onOpen()
                  return
                }
                props.onToggle(on)
              }}
              aria-label={`${recipe.name} on`}
            />
          ) : (
            <Button size='sm' variant='outline' onClick={props.onOpen}>
              Add
            </Button>
          )}
        </div>
        <p className='line-clamp-3 text-sm text-pretty text-muted-foreground'>
          {recipe.description}
        </p>
        <p
          className={cn(
            'mt-auto truncate border-t border-border pt-3 text-xs text-muted-foreground',
            recipe.problem && 'text-destructive',
          )}
        >
          {recipeRunLine({ recipe }).text}
        </p>
      </div>
    </Card>
  )
}
