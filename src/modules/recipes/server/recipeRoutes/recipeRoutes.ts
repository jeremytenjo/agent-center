import { z } from 'zod'

import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import { readBody, sendJson } from '../../../../server/api/http/http'
import type { Route, RouteProps } from '../../../../server/api/routeContext/routeContext'
import { isTrustedHostRequest } from '../../../handoffs/server'
import {
  addRecipe,
  claimDueRecipeRuns,
  findRecipe,
  linkRecipeSetupConversation,
  listRecipeSummaries,
  readRecipeDetail,
  readRecipeState,
  recipeRunMessage,
  recipeRunTitle,
  recipeSetupBrief,
  recipeWorkFolder,
  recordRecipeRunFailed,
  recordRecipeRunStarted,
  removeRecipe,
  setRecipeOn,
  readRecipeSchedules,
} from '../../core'
import { startRecipeConversation } from '../startRecipeConversation/startRecipeConversation'

/**
 * Recipe endpoints. Handlers validate, call the recipes core, and broadcast
 * `recipes-changed`. Firing schedules is the desktop scheduler's job: that
 * route needs the desktop host token, so an agent can't start runs in a loop.
 * Run now is a person's action in the UI, like starting any conversation.
 */

const recipePath = (suffix = '') =>
  new RegExp(`^/api/recipes/([a-z0-9][a-z0-9-]{0,63})${suffix}$`)

const seenHabitSchema = z
  .object({
    name: z.string().max(200).optional(),
    habit: z.string().max(4_000).optional(),
  })
  .strict()

const setOnSchema = seenHabitSchema.extend({ on: z.boolean() }).strict()

const newRecipeSchema = z
  .object({ text: z.string().trim().max(4_000).optional() })
  .strict()

const runRecipeSchema = z
  .object({ scheduleId: z.string().trim().min(1).max(64).optional() })
  .strict()

const parse = async <T>(props: {
  schema: z.ZodType<T>
  request: RouteProps['request']
  message: string
}): Promise<T> => {
  const parsed = props.schema.safeParse(await readBody({ request: props.request }))
  if (!parsed.success)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: props.message,
    })
  return parsed.data
}

const changed = (props: RouteProps) =>
  props.broadcast({ type: 'recipes-changed', at: new Date().toISOString() })

const conversations = async (props: RouteProps) =>
  (await props.conversationSummaries.list()).summaries

/** Starts one run of a recipe and records it. */
async function startRun(props: {
  route: RouteProps
  recipe: NonNullable<Awaited<ReturnType<typeof findRecipe>>['recipe']>
  scheduleId?: string
  now: Date
}): Promise<{ conversationId: string }> {
  const root = props.route.options.root
  const { schedules } = await readRecipeSchedules({ root, id: props.recipe.id })
  const schedule = schedules.find((item) => item.id === props.scheduleId)
  const { folder } = recipeWorkFolder({ root, id: props.recipe.id })
  const { conversationId } = await startRecipeConversation({
    root,
    conversationRunner: props.route.conversationRunner,
    title: recipeRunTitle({ recipe: props.recipe, at: props.now }).title,
    message: recipeRunMessage({ recipe: props.recipe, schedule, workFolder: folder })
      .message,
    subject: {
      kind: 'recipe',
      recipeId: props.recipe.id,
      purpose: 'run',
      ...(schedule ? { scheduleId: schedule.id } : {}),
    },
  })
  await recordRecipeRunStarted({
    root,
    recipeId: props.recipe.id,
    ...(schedule ? { scheduleId: schedule.id } : {}),
    conversationId,
    now: props.now,
  })
  return { conversationId }
}

export const recipeRoutes: Route[] = [
  {
    method: 'GET',
    path: '/api/recipes',
    handle: async (props) => {
      sendJson({
        response: props.response,
        status: 200,
        body: await listRecipeSummaries({
          root: props.options.root,
          conversations: await conversations(props),
        }),
      })
    },
  },
  {
    method: 'POST',
    path: '/api/recipes/new',
    handle: async (props) => {
      const body = await parse({
        schema: newRecipeSchema,
        request: props.request,
        message: 'Describe the recipe in at most 4,000 characters.',
      })
      const { conversationId } = await startRecipeConversation({
        root: props.options.root,
        conversationRunner: props.conversationRunner,
        title: 'New recipe',
        message: body.text
          ? `Help me write a new recipe for this project: ${body.text}`
          : 'Help me write a new recipe for this project. Ask me what technique I want to keep.',
      })
      sendJson({ response: props.response, status: 201, body: { conversationId } })
    },
  },
  {
    method: 'POST',
    path: '/api/recipes/scheduled-runs',
    handle: async (props) => {
      if (
        !isTrustedHostRequest({
          request: props.request,
          hostToken: props.publishingHostToken,
        }).trusted
      )
        throw new AgentCenterError({
          code: ERROR_CODES.repositoryBoundary,
          message:
            'Only the Agent Center desktop host fires recipe schedules. Use Run now to start a run.',
        })
      const root = props.options.root
      const now = new Date()
      const { runs, skipped } = await claimDueRecipeRuns({ root, now })
      const started = await Promise.all(
        runs.map((run) =>
          startRun({ route: props, recipe: run.recipe, scheduleId: run.schedule.id, now })
            .then(({ conversationId }) => ({ recipeId: run.recipe.id, conversationId }))
            .catch(async (error: unknown) => {
              const message = error instanceof Error ? error.message : String(error)
              await recordRecipeRunFailed({
                root,
                recipeId: run.recipe.id,
                scheduleId: run.schedule.id,
                error: message,
                now,
              }).catch(() => undefined)
              return { recipeId: run.recipe.id, error: message }
            }),
        ),
      )
      if (runs.length || skipped > 0) changed(props)
      sendJson({ response: props.response, status: 200, body: { runs: started } })
    },
  },
  {
    method: 'GET',
    path: recipePath(),
    handle: async (props) => {
      const { recipe } = await readRecipeDetail({
        root: props.options.root,
        id: props.match[1],
        conversations: await conversations(props),
      })
      if (!recipe)
        throw new AgentCenterError({
          code: ERROR_CODES.selectionNotFound,
          message: `There is no recipe ${props.match[1]} in this project.`,
        })
      sendJson({ response: props.response, status: 200, body: { recipe } })
    },
  },
  {
    method: 'POST',
    path: recipePath('/add'),
    handle: async (props) => {
      const seen = await parse({
        schema: seenHabitSchema,
        request: props.request,
        message: 'The recipe could not be added.',
      })
      const root = props.options.root
      const { recipe, needsSetup, workFolder } = await addRecipe({
        root,
        id: props.match[1],
        seen,
      })
      let conversationId: string | undefined
      if (needsSetup) {
        try {
          conversationId = (
            await startRecipeConversation({
              root,
              conversationRunner: props.conversationRunner,
              title: `Set up ${recipe.name}`,
              message: recipeSetupBrief({ recipe, workFolder }).message,
              subject: { kind: 'recipe', recipeId: recipe.id, purpose: 'setup' },
            })
          ).conversationId
        } catch (error) {
          // Without its setup conversation the recipe would sit in Setting up forever.
          await removeRecipe({ root, id: recipe.id })
          throw error
        }
        await linkRecipeSetupConversation({ root, id: recipe.id, conversationId })
      }
      changed(props)
      sendJson({
        response: props.response,
        status: 200,
        body: conversationId ? { conversationId } : {},
      })
    },
  },
  {
    method: 'POST',
    path: recipePath('/on'),
    handle: async (props) => {
      const body = await parse({
        schema: setOnSchema,
        request: props.request,
        message: 'Say whether the recipe is on.',
      })
      await setRecipeOn({
        root: props.options.root,
        id: props.match[1],
        on: body.on,
        seen: { name: body.name, habit: body.habit },
      })
      changed(props)
      sendJson({ response: props.response, status: 200, body: { on: body.on } })
    },
  },
  {
    method: 'POST',
    path: recipePath('/run'),
    handle: async (props) => {
      const body = await parse({
        schema: runRecipeSchema,
        request: props.request,
        message: 'Choose a valid schedule to run.',
      })
      const root = props.options.root
      const { recipe } = await findRecipe({ root, id: props.match[1] })
      const { state } = await readRecipeState({ root })
      if (!recipe || !state.recipes[props.match[1]])
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Add the recipe before running it.',
        })
      if (!recipe.eachRun && !recipe.setup)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message:
            'A habit has no runs: it applies to every conversation while it is on.',
        })
      const { schedules } = await readRecipeSchedules({ root, id: recipe.id })
      if (
        body.scheduleId &&
        !schedules.some((schedule) => schedule.id === body.scheduleId)
      )
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: `There is no schedule ${body.scheduleId} on ${recipe.name}.`,
        })
      const { conversationId } = await startRun({
        route: props,
        recipe,
        scheduleId: body.scheduleId ?? schedules[0]?.id,
        now: new Date(),
      })
      changed(props)
      sendJson({ response: props.response, status: 201, body: { conversationId } })
    },
  },
  {
    method: 'DELETE',
    path: recipePath(),
    handle: async (props) => {
      await removeRecipe({ root: props.options.root, id: props.match[1] })
      changed(props)
      sendJson({ response: props.response, status: 200, body: { removed: true } })
    },
  },
]
