import { openConversation } from '../../../../../lib/openConversation/openConversation'
import { apiDelete, apiPost } from '../../../../../utils/api'

type Seen = { name: string; habit?: string }

/**
 * Adds a recipe. A recipe that needs setup starts its Recipe Agent
 * conversation, which opens in the agents rail.
 */
export async function addRecipe(props: { id: string; seen: Seen }): Promise<void> {
  const { conversationId } = await apiPost<{ conversationId?: string }>({
    path: `/api/recipes/${props.id}/add`,
    body: {
      name: props.seen.name,
      ...(props.seen.habit ? { habit: props.seen.habit } : {}),
    },
  })
  if (conversationId) openConversation({ conversationId })
}

export async function setRecipeOn(props: {
  id: string
  on: boolean
  seen: Seen
}): Promise<void> {
  await apiPost({
    path: `/api/recipes/${props.id}/on`,
    body: {
      on: props.on,
      name: props.seen.name,
      ...(props.seen.habit ? { habit: props.seen.habit } : {}),
    },
  })
}

export async function runRecipeNow(props: {
  id: string
  scheduleId?: string
}): Promise<void> {
  const { conversationId } = await apiPost<{ conversationId: string }>({
    path: `/api/recipes/${props.id}/run`,
    body: props.scheduleId ? { scheduleId: props.scheduleId } : {},
  })
  openConversation({ conversationId })
}

export async function removeRecipe(props: { id: string }): Promise<void> {
  await apiDelete({ path: `/api/recipes/${props.id}`, body: {} })
}

/** Starts a Recipe Agent conversation that writes a new recipe with the person. */
export async function startNewRecipe(): Promise<void> {
  const { conversationId } = await apiPost<{ conversationId: string }>({
    path: '/api/recipes/new',
    body: {},
  })
  openConversation({ conversationId })
}
