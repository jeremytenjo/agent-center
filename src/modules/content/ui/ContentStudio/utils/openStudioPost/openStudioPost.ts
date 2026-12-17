import { contentApi, type ContentReference, type StudioList } from '../../studioApi'

const OPEN_STUDIO_POST_EVENT = 'agent-center:open-studio-post'

let pendingPost: ContentReference | null = null

/** Requests Content Studio to open a specific post, queueing it if not mounted yet. */
export function requestOpenStudioPost(props: ContentReference): void {
  const reference: ContentReference = { projectId: props.projectId, id: props.id }
  pendingPost = reference
  window.dispatchEvent(
    new CustomEvent<ContentReference>(OPEN_STUDIO_POST_EVENT, { detail: reference }),
  )
}

/** Returns and clears any post requested before Content Studio mounted. */
export function takePendingStudioPost(): { post: ContentReference | null } {
  const post = pendingPost
  pendingPost = null
  return { post }
}

/** Subscribes to post-open requests while Content Studio is mounted. */
export function subscribeOpenStudioPost(props: {
  onOpen: (reference: ContentReference) => void
}): { unsubscribe: () => void } {
  const listener = (event: Event) => {
    const detail = (event as CustomEvent<ContentReference>).detail
    if (!detail) return
    pendingPost = null
    props.onOpen(detail)
  }
  window.addEventListener(OPEN_STUDIO_POST_EVENT, listener)
  return {
    unsubscribe: () => window.removeEventListener(OPEN_STUDIO_POST_EVENT, listener),
  }
}

export type StudioPostSummary = {
  projectId: string
  id: string
  title: string
  status: string | null
}

/** Lists posts in the current project for quick search (e.g. the command palette). */
export async function listStudioPosts(): Promise<{ posts: StudioPostSummary[] }> {
  const list = await contentApi<StudioList>({
    body: {
      operation: 'list',
      filters: { category: 'posts', limit: 200 },
    },
  })
  const posts: StudioPostSummary[] = []
  list.entries.forEach((entry) => {
    if (!entry.id) return
    posts.push({
      projectId: entry.projectId,
      id: entry.id,
      title: entry.title?.trim() || entry.path.split('/').at(-1) || entry.id,
      status: entry.status,
    })
  })
  return { posts }
}
