import { PlusIcon } from 'lucide-react'
import { useState } from 'react'

import { useApiResource } from '../../../../hooks/useApiResource'
import {
  recipeListResponseSchema,
  type RecipeSummary,
} from '../../../../schemas/recipe.schema'
import { ErrorState } from '../../../../components/ui/Ui'
import { Alert, AlertDescription, AlertTitle } from '../../../../components/ui/alert'
import { Button } from '../../../../components/ui/button'
import { Skeleton } from '../../../../components/ui/skeleton'
import { RecipeCard } from '../RecipeCard/RecipeCard'
import { RecipeDetail } from '../RecipeDetail/RecipeDetail'
import {
  addRecipe,
  removeRecipe,
  runRecipeNow,
  setRecipeOn,
  startNewRecipe,
} from '../utils/recipesApi/recipesApi'

const RECIPE_EVENTS = { types: ['recipes-changed', 'agent-conversations-changed'] }

type RecipeLike = Pick<RecipeSummary, 'id' | 'name' | 'habit'>

const seenOf = (recipe: RecipeLike) => ({
  name: recipe.name,
  ...(recipe.habit ? { habit: recipe.habit } : {}),
})

/**
 * The project's Recipes tab: techniques worth keeping. Built-in recipes come
 * with Agent Center and the project can add its own. Adding one starts a
 * Recipe Agent conversation that sets it up; its switch pauses it.
 */
export function RecipesPanel() {
  const [openId, setOpenId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const { data, error, loading, refresh } = useApiResource({
    path: '/api/recipes',
    schema: recipeListResponseSchema,
    events: RECIPE_EVENTS,
    pollMs: 30_000,
  })

  const act = async (run: () => Promise<void>) => {
    setBusy(true)
    setActionError(null)
    try {
      await run()
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(false)
      refresh()
    }
  }

  const toggle = (recipe: RecipeLike, on: boolean) =>
    act(() => setRecipeOn({ id: recipe.id, on, seen: seenOf(recipe) }))

  if (openId)
    return (
      <RecipeDetail
        id={openId}
        busy={busy}
        error={actionError}
        onBack={() => {
          setActionError(null)
          setOpenId(null)
        }}
        onAdd={(recipe) => act(() => addRecipe({ id: recipe.id, seen: seenOf(recipe) }))}
        onToggle={toggle}
        onRun={(recipe, scheduleId) =>
          act(() => runRecipeNow({ id: recipe.id, scheduleId }))
        }
        onRemove={(recipe) =>
          act(async () => {
            await removeRecipe({ id: recipe.id })
            setOpenId(null)
          })
        }
      />
    )

  const recipes = data?.recipes ?? []
  return (
    <div className='mx-auto flex w-full max-w-5xl flex-col gap-6 p-6'>
      <div className='flex flex-wrap items-start justify-between gap-4'>
        <div className='flex max-w-xl flex-col gap-1'>
          <h2 className='text-2xl font-semibold text-balance'>Recipes</h2>
          <p className='text-sm text-pretty text-muted-foreground'>
            Techniques worth keeping. Add one and an agent sets it up with you; switch it
            off and on whenever you like. Scheduled recipes run while Agent Center is
            open, in the background too.
          </p>
        </div>
        <Button variant='outline' onClick={() => act(startNewRecipe)} disabled={busy}>
          <PlusIcon data-icon='inline-start' />
          New recipe
        </Button>
      </div>
      {actionError ? <p className='text-sm text-destructive'>{actionError}</p> : null}
      {error ? <ErrorState message={error} onRetry={refresh} /> : null}
      {data?.errors.length ? (
        <Alert>
          <AlertTitle>Some project recipes could not be read</AlertTitle>
          <AlertDescription>
            <ul className='flex flex-col gap-1'>
              {data.errors.map((item) => (
                <li key={item.file}>
                  {item.file}: {item.message}
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      ) : null}
      <div className='grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3'>
        {loading && !data
          ? Array.from({ length: 4 }, (_, index) => (
              <Skeleton key={index} className='h-64 rounded-xl' />
            ))
          : recipes.map((recipe) => (
              <RecipeCard
                key={recipe.id}
                recipe={recipe}
                busy={busy}
                onOpen={() => {
                  setActionError(null)
                  setOpenId(recipe.id)
                }}
                onToggle={(on) => toggle(recipe, on)}
              />
            ))}
      </div>
    </div>
  )
}
