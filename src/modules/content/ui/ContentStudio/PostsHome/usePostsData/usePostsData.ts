import { useEffect, useState } from 'react'
import useSWR from 'swr'
import { contentApi, type StudioList } from '../../studioApi'
import {
  calendarEvents,
  portfolioCalendarJobs,
} from '../utils/calendarEvents/calendarEvents'
import { publishingApi, type PublishingCatalog } from '../../Publishing/publishingApi'
import type { PostChats } from '../PostChatMarker'
import type { PostsBoardProps } from '../PostsBoard'
import { movePost } from '../utils/movePost/movePost'

export type PostsLayout = 'table' | 'board' | 'calendar'
const layouts: readonly PostsLayout[] = ['table', 'board', 'calendar']
const layoutKey = 'agent-center:content-studio:posts-layout'
export const pageSize = 30
export const boardLimit = 200
export const initialFilters = {
  search: '',
  type: '',
  tag: '',
  context: '',
  featureId: '',
  status: 'all',
  sort: 'publishing',
}

function isLayout(value: string | null): value is PostsLayout {
  return layouts.includes(value as PostsLayout)
}

function storedLayout(): PostsLayout {
  try {
    const value = window.localStorage.getItem(layoutKey)
    return isLayout(value) ? value : 'table'
  } catch {
    return 'table'
  }
}

export type PostsFilters = typeof initialFilters

/** The posts list, its chats and publishing queue, and the layout and filters that pick them. */
export function usePostsData(props: { active: boolean; projectId?: string }) {
  const [layout, setLayout] = useState<PostsLayout>(storedLayout)
  const [filters, setFilters] = useState(initialFilters)
  const [searchFilters, setSearchFilters] = useState(initialFilters)
  const [offset, setOffset] = useState(0)
  const [moveError, setMoveError] = useState<unknown>()
  // The board and calendar show every post they can, in every status.
  const board = layout === 'board' || layout === 'calendar'
  const calendar = layout === 'calendar'
  // Scheduled dates come from the publishing queue, so the table orders by them
  // itself and loads the posts the way the board does.
  const ordered = !board && searchFilters.sort === 'publishing'
  const loadsAll = board || ordered
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearchFilters(filters)
      setOffset(0)
    }, 250)
    return () => window.clearTimeout(timer)
  }, [filters])
  const list = useSWR<StudioList>(
    props.active && props.projectId
      ? ['studio-list', props.projectId, layout, searchFilters, loadsAll ? 0 : offset]
      : null,
    () =>
      contentApi({
        body: {
          operation: 'list',
          projectId: props.projectId,
          filters: {
            category: 'posts',
            associatedFeatureId: searchFilters.featureId.trim() || undefined,
            search: searchFilters.search.trim() || undefined,
            tag: searchFilters.tag.trim() || undefined,
            type: searchFilters.type.trim() || undefined,
            context: searchFilters.context.trim() || undefined,
            // The board shows every status as a column; the calendar every post with a date.
            status:
              board || searchFilters.status === 'all' ? undefined : searchFilters.status,
            sort: searchFilters.sort === 'created' ? 'created' : 'updated',
            offset: loadsAll ? 0 : offset,
            limit: loadsAll ? boardLimit : pageSize,
          },
        },
      }),
    { revalidateOnFocus: false, keepPreviousData: true },
  )
  const ids = (list.data?.entries ?? []).flatMap((row) => (row.id ? [row.id] : []))
  const chats = useSWR<{ conversations: PostChats }>(
    props.active && props.projectId && ids.length
      ? ['post-conversations', props.projectId, ids.join(',')]
      : null,
    () =>
      contentApi({
        body: {
          operation: 'post.conversations',
          projectId: props.projectId,
          ids,
        },
      }),
    { refreshInterval: 10_000, revalidateOnFocus: false },
  )
  // Scheduled sends live in the publishing queue, not the post files.
  const publishing = useSWR<PublishingCatalog>(
    props.active && props.projectId && (calendar || !board)
      ? ['publishing-calendar', props.projectId]
      : null,
    () =>
      publishingApi({
        body: { operation: 'catalog', projectId: props.projectId },
      }),
    { refreshInterval: 10_000, revalidateOnFocus: false },
  )
  const changeLayout = (value: string) => {
    const next: PostsLayout = isLayout(value) ? value : 'table'
    setLayout(next)
    try {
      window.localStorage.setItem(layoutKey, next)
    } catch {
      // Remembering the layout is optional.
    }
  }
  const advancedFilters = [
    filters.type,
    filters.tag,
    filters.context,
    filters.featureId,
  ].filter(Boolean).length
  const hasListFilters = Boolean(
    advancedFilters ||
    filters.search ||
    (!board && filters.status !== initialFilters.status),
  )
  const rows = list.data?.entries ?? []
  const { events } = calendarEvents({
    rows,
    // With a search or filter on, only the posts it matched.
    jobs: [
      ...(publishing.data?.jobs ?? []),
      ...portfolioCalendarJobs({
        projectId: props.projectId ?? '',
        items: publishing.data?.portfolioSchedules ?? [],
      }).jobs,
    ].filter(
      (job) =>
        !hasListFilters ||
        rows.some((row) => row.projectId === job.projectId && row.id === job.contentId),
    ),
  })
  const onMove: PostsBoardProps['onMove'] = async ({ row, status }) => {
    setMoveError(undefined)
    try {
      await movePost({ projectId: row.projectId, id: row.id, status })
    } catch (error) {
      setMoveError(error)
    } finally {
      void list.mutate()
    }
  }
  return {
    layout,
    changeLayout,
    filters,
    setFilters,
    offset,
    setOffset,
    moveError,
    board,
    calendar,
    ordered,
    loadsAll,
    list,
    chats,
    publishing,
    advancedFilters,
    hasListFilters,
    rows,
    events,
    onMove,
  }
}
