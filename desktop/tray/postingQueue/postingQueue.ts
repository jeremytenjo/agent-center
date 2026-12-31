import { readFileSync } from 'node:fs'
import path from 'node:path'

import {
  isLatePortfolioPublish,
  readPortfolioSchedule,
  repositoryRootOf,
} from '../../../src/modules/content/core/publishing/portfolioSchedule/portfolioSchedule'
import { publishLockHolder } from '../../../src/modules/content/core/publishing/publishLock/publishLock'
import { projectDataDirectory } from '../../../src/core/storage/projectDataDirectory/projectDataDirectory'

/**
 * Scheduled posts being published now: the post whose Content Agent holds the
 * Mac-wide publishing lock, and how many due posts wait behind it. Only set
 * while a scheduled publish runs or posts wait.
 */
export type PostingQueue = { posting?: { title: string }; queued: number }

/** The post conversation's title, without its `Post: ` prefix. */
function postTitle(props: { root: string; conversationId: string }): string {
  try {
    const conversation = JSON.parse(
      readFileSync(
        path.join(
          projectDataDirectory({ root: props.root }),
          'conversations',
          `${props.conversationId}.json`,
        ),
        'utf8',
      ),
    ) as { title?: unknown }
    if (typeof conversation.title === 'string' && conversation.title.trim())
      return conversation.title.replace(/^Post:\s*/, '')
  } catch {
    /* Falls back to a generic name. */
  }
  return 'A scheduled post'
}

/**
 * Reads the publishing lock and every project's agent-run publish schedule.
 * A post counts once however many destinations it waits to send to.
 */
export async function readPostingQueue(props: {
  directories: string[]
  now?: Date
}): Promise<{ queue: PostingQueue | undefined }> {
  const now = props.now ?? new Date()
  const { holder } = await publishLockHolder({ now })
  const roots = new Set(
    props.directories.flatMap((directory) => repositoryRootOf(directory) ?? []),
  )
  const waiting = new Set<string>()
  for (const repositoryRoot of roots) {
    const { items } = await readPortfolioSchedule({ repositoryRoot }).catch(() => ({
      items: [],
    }))
    for (const item of items)
      if (
        item.status === 'scheduled' &&
        Date.parse(item.scheduledAt) <= now.getTime() &&
        !isLatePortfolioPublish({ item, now: now.getTime() })
      )
        waiting.add(`${repositoryRoot}\n${item.contentId}`)
  }
  if (!holder && !waiting.size) return { queue: undefined }
  return {
    queue: {
      ...(holder
        ? {
            posting: {
              title: postTitle({
                root: holder.root,
                conversationId: holder.conversationId,
              }),
            },
          }
        : {}),
      queued: waiting.size,
    },
  }
}

/** The menu line about scheduled posts being published, if any are. */
export function postingQueueLine(props: { queue?: PostingQueue }): string | undefined {
  const { queue } = props
  if (!queue) return undefined
  const more = queue.queued
    ? `${queue.queued} scheduled post${queue.queued === 1 ? '' : 's'} queued`
    : ''
  if (!queue.posting) return more
  return `Posting “${queue.posting.title}”${more ? ` · ${more}` : ''}`
}
