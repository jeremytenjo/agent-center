import { expect, test } from 'vitest'
import { render } from 'vitest-browser-react'

import { useAgentTypeFilter } from '../../src/pages/AgentCenterPage/AgentSidebar/AgentTypeFilter/AgentTypeFilter'
import type { ListedAgentConversation } from '../../src/pages/AgentCenterPage/agentCenterTypes'

const conversation = (
  id: string,
  typeId: string,
  extra: Partial<ListedAgentConversation> = {},
): ListedAgentConversation => ({
  id,
  typeId,
  typeName: typeId === 'scheduled' ? 'Scheduled' : 'Content Agent',
  title: id,
  modelId: 'model',
  effort: 'medium',
  messageCount: 1,
  createdAt: '2026-12-30T00:00:00.000Z',
  updatedAt: '2026-12-30T00:00:00.000Z',
  ...extra,
})

const conversations = [
  conversation('Post chat', 'content-agent', {
    subject: { kind: 'post' },
  }),
  conversation('Scheduled publish', 'content-agent', {
    subject: { kind: 'post', scheduled: true },
    workingSince: '2026-12-30T00:30:00.000Z',
  }),
  conversation('Daily posts', 'content-agent', {
    subject: { kind: 'daily-content' },
    unread: true,
  }),
]

// Settled runs leave the active list but stay in `conversations`; their unread state must not count.
const settledRun = conversation('Settled publish', 'content-agent', {
  subject: { kind: 'post', scheduled: true },
  unread: true,
  archivedAt: '2026-12-30T01:00:00.000Z',
})

function Harness() {
  const filter = useAgentTypeFilter({
    features: [],
    conversations: [...conversations, settledRun],
    settled: [settledRun],
    entries: conversations.map((item) => ({
      kind: 'agent' as const,
      key: item.id,
      timestamp: item.updatedAt,
      pinned: false,
      conversation: item,
    })),
  })
  return (
    <div>
      <button type='button' onClick={() => filter.select(null)}>
        All agents
      </button>
      <button type='button' onClick={() => filter.select('scheduled')}>
        Scheduled
      </button>
      <button type='button' onClick={() => filter.select('content-agent')}>
        Content Agent
      </button>
      <p>hasScheduled {String(filter.hasScheduled)}</p>
      <p>scheduledCount {filter.scheduledCount}</p>
      <p>scheduledUnread {filter.scheduledUnreadCount}</p>
      <p>scheduledRunning {filter.scheduledRunningCount}</p>
      <ul aria-label='Listed'>
        {filter.entries.map((entry) =>
          entry.kind === 'agent' ? (
            <li key={entry.conversation.id}>{entry.conversation.id}</li>
          ) : null,
        )}
      </ul>
    </div>
  )
}

const listed = (screen: Awaited<ReturnType<typeof render>>) =>
  screen
    .getByRole('listitem')
    .elements()
    .map((item) => item.textContent)

test('nightly content runs and scheduled publishes leave All agents and list under Scheduled', async () => {
  const screen = await render(<Harness />)
  await expect.element(screen.getByText('hasScheduled true')).toBeVisible()
  await expect.element(screen.getByText('scheduledCount 2')).toBeVisible()
  await expect.element(screen.getByText('scheduledUnread 1')).toBeVisible()
  await expect.element(screen.getByText('scheduledRunning 1')).toBeVisible()
  await expect.poll(() => listed(screen)).toEqual(['Post chat'])

  await screen.getByRole('button', { name: 'Scheduled' }).click()
  await expect.poll(() => listed(screen)).toEqual(['Scheduled publish', 'Daily posts'])

  await screen.getByRole('button', { name: 'Content Agent' }).click()
  await expect.poll(() => listed(screen)).toEqual(['Post chat'])
})
