import { ArrowLeftIcon, PlayIcon, Trash2Icon } from 'lucide-react'

import { useApiResource } from '../../../../hooks/useApiResource'
import { openConversation } from '../../../../lib/openConversation/openConversation'
import {
  recipeDetailResponseSchema,
  type RecipeDetail as RecipeDetailView,
} from '../../../../schemas/recipe.schema'
import { cn } from '../../../../lib/utils'
import { ErrorState } from '../../../../components/ui/Ui'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '../../../../components/ui/alert-dialog'
import { Badge } from '../../../../components/ui/badge'
import { Button } from '../../../../components/ui/button'
import { Skeleton } from '../../../../components/ui/skeleton'
import { Switch } from '../../../../components/ui/switch'
import { RecipeExamples } from '../RecipeExamples/RecipeExamples'
import { RecipeMarkdown } from '../RecipeMarkdown/RecipeMarkdown'
import { formatNextRun, recipeRunLine } from '../utils/recipeRunLine/recipeRunLine'

const RECIPE_EVENTS = { types: ['recipes-changed', 'agent-conversations-changed'] }

function Heading(props: { children: string }) {
  return <h3 className='text-sm font-medium text-balance'>{props.children}</h3>
}

function RecipeActions(props: {
  recipe: RecipeDetailView
  busy: boolean
  onAdd: () => void
  onToggle: (on: boolean) => void
  onRun: () => void
  onRemove: () => void
}) {
  const { recipe } = props
  if (recipe.state === 'add')
    return (
      <Button onClick={props.onAdd} disabled={props.busy}>
        {recipe.kind === 'habit' ? 'Switch on' : 'Add and set up'}
      </Button>
    )
  return (
    <div className='flex flex-wrap items-center gap-2'>
      <Switch
        checked={recipe.state === 'on' || recipe.state === 'settingUp'}
        disabled={props.busy}
        onCheckedChange={props.onToggle}
        aria-label={`${recipe.name} on`}
      />
      {recipe.kind === 'scheduled' ? (
        <Button
          variant='outline'
          size='sm'
          onClick={props.onRun}
          disabled={props.busy || recipe.state === 'settingUp'}
          title={recipe.state === 'settingUp' ? 'Finish setup before running' : undefined}
        >
          <PlayIcon data-icon='inline-start' />
          Run now
        </Button>
      ) : null}
      {recipe.setupConversationId ? (
        <Button
          variant='ghost'
          size='sm'
          onClick={() =>
            openConversation({ conversationId: recipe.setupConversationId ?? '' })
          }
        >
          Open setup
        </Button>
      ) : null}
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button variant='ghost' size='sm' disabled={props.busy}>
            <Trash2Icon data-icon='inline-start' />
            Remove
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {recipe.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Its schedules and habit will stop. Its work folder and run history stay in
              this project if you add it again later.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant='destructive' onClick={props.onRemove}>
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

/** A recipe's page: what it is, what it sets up, examples, schedules and runs. */
export function RecipeDetail(props: {
  id: string
  busy: boolean
  error: string | null
  onBack: () => void
  onAdd: (recipe: RecipeDetailView) => void
  onToggle: (recipe: RecipeDetailView, on: boolean) => void
  onRun: (recipe: RecipeDetailView, scheduleId?: string) => void
  onRemove: (recipe: RecipeDetailView) => void
}) {
  const { data, error, refresh } = useApiResource({
    path: `/api/recipes/${props.id}`,
    schema: recipeDetailResponseSchema,
    events: RECIPE_EVENTS,
    pollMs: 30_000,
  })
  const recipe = data?.recipe
  return (
    <div className='mx-auto flex w-full max-w-3xl flex-col gap-6 p-6'>
      <Button variant='ghost' size='sm' className='w-fit' onClick={props.onBack}>
        <ArrowLeftIcon data-icon='inline-start' />
        Recipes
      </Button>
      {error ? <ErrorState message={error} onRetry={refresh} /> : null}
      {!recipe && !error ? <Skeleton className='h-64 w-full' /> : null}
      {recipe ? (
        <>
          <div
            className='h-28 rounded-xl bg-muted'
            style={recipe.color ? { backgroundColor: recipe.color } : undefined}
          />
          <div className='flex flex-col gap-3'>
            <div className='flex items-center gap-3'>
              <span aria-hidden='true' className='text-3xl'>
                {recipe.icon}
              </span>
              <h2 className='text-2xl font-semibold text-balance'>{recipe.name}</h2>
              {recipe.source === 'project' ? (
                <Badge variant='outline'>Project</Badge>
              ) : null}
            </div>
            <p className='text-pretty text-muted-foreground'>{recipe.description}</p>
            <p
              className={cn(
                'text-xs text-muted-foreground',
                recipe.problem && 'text-destructive',
              )}
            >
              {recipeRunLine({ recipe }).text}
            </p>
            <RecipeActions
              recipe={recipe}
              busy={props.busy}
              onAdd={() => props.onAdd(recipe)}
              onToggle={(on) => props.onToggle(recipe, on)}
              onRun={() => props.onRun(recipe)}
              onRemove={() => props.onRemove(recipe)}
            />
            {props.error ? (
              <p className='text-sm text-destructive'>{props.error}</p>
            ) : null}
          </div>
          {recipe.about ? (
            <section className='flex flex-col gap-2'>
              <Heading>About</Heading>
              <RecipeMarkdown text={recipe.about} className='text-sm' />
            </section>
          ) : null}
          {recipe.adds.length ? (
            <section className='flex flex-col gap-2'>
              <Heading>What it sets up</Heading>
              <dl className='grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm'>
                {recipe.adds.map((item) => (
                  <div key={item.label} className='contents'>
                    <dt className='text-muted-foreground'>{item.label}</dt>
                    <dd className='text-pretty'>{item.text}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ) : null}
          {recipe.habit ? (
            <section className='flex flex-col gap-2'>
              <Heading>What every agent is told while it is on</Heading>
              <p className='rounded-lg bg-muted/40 p-3 text-sm text-pretty whitespace-pre-wrap ring-1 ring-foreground/10'>
                {recipe.habit}
              </p>
              <p className='text-xs text-muted-foreground'>
                {new TextEncoder().encode(recipe.habit).length} bytes in every
                conversation
              </p>
              {recipe.habitSwitchedOn ? (
                <p className='text-xs text-muted-foreground'>
                  The file changed since you switched it on. Agents still get the earlier
                  wording; switch it off and on to use this one.
                </p>
              ) : null}
            </section>
          ) : null}
          {recipe.examples.length ? (
            <section className='flex flex-col gap-2'>
              <Heading>Example</Heading>
              <RecipeExamples examples={recipe.examples} />
            </section>
          ) : null}
          {recipe.schedules.length ? (
            <section className='flex flex-col gap-2'>
              <Heading>Schedules</Heading>
              <ul className='flex flex-col gap-1 text-sm'>
                {recipe.schedules.map((schedule) => (
                  <li
                    key={schedule.id}
                    className='flex items-center justify-between gap-4'
                  >
                    <span>{schedule.title}</span>
                    <span className='flex items-center gap-2 text-muted-foreground'>
                      {schedule.paused
                        ? 'Paused'
                        : schedule.nextRunAt
                          ? `Next ${formatNextRun({ at: schedule.nextRunAt }).text.toLowerCase()}`
                          : schedule.cron}
                      {recipe.schedules.length > 1 && recipe.state !== 'settingUp' ? (
                        <Button
                          variant='ghost'
                          size='sm'
                          disabled={props.busy}
                          onClick={() => props.onRun(recipe, schedule.id)}
                          aria-label={`Run ${schedule.title}`}
                        >
                          <PlayIcon data-icon='inline-start' />
                          Run
                        </Button>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {recipe.runs.length ? (
            <section className='flex flex-col gap-2'>
              <Heading>Recent runs</Heading>
              <ul className='flex flex-col'>
                {recipe.runs.map((run) => (
                  <li key={`${run.at}-${run.conversationId ?? run.outcome}`}>
                    <button
                      type='button'
                      disabled={!run.conversationId}
                      onClick={() =>
                        run.conversationId &&
                        openConversation({ conversationId: run.conversationId })
                      }
                      className='flex w-full items-center justify-between gap-4 rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 disabled:hover:bg-transparent'
                    >
                      <span
                        className={cn(
                          'truncate',
                          run.outcome === 'failed' && 'text-destructive',
                        )}
                      >
                        {run.title}
                      </span>
                      <span className='flex shrink-0 items-center gap-2 text-xs text-muted-foreground'>
                        {run.outcome === 'failed' ? (
                          <Badge variant='destructive'>Failed</Badge>
                        ) : null}
                        {run.working ? <Badge variant='secondary'>Working</Badge> : null}
                        {run.needsYou ? <Badge>Needs you</Badge> : null}
                        {new Date(run.at).toLocaleDateString(undefined, {
                          day: 'numeric',
                          month: 'short',
                        })}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {recipe.file || recipe.workFolder ? (
            <p className='text-xs text-pretty text-muted-foreground'>
              {recipe.file ? `Recipe file: ${recipe.file}. ` : ''}
              {recipe.workFolder ? `Work folder: ${recipe.workFolder}` : ''}
            </p>
          ) : null}
        </>
      ) : null}
    </div>
  )
}
