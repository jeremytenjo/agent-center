import {
  BriefcaseIcon,
  ChevronDownIcon,
  MessageSquareIcon,
  PlugIcon,
  PlusIcon,
  SparklesIcon,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import useSWR from 'swr'

import { AgentConversationPane } from '../../components/AgentConversationPane/AgentConversationPane'
import { AppPageHeader } from '../../components/AppPageHeader/AppPageHeader'
import { PanelTabList, PanelTabTrigger } from '../../components/PanelTab/PanelTab'
import { Badge } from '../../components/ui/badge'
import { Button } from '../../components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu'
import { Tabs } from '../../components/ui/tabs'
import { EmptyState } from '../../components/ui/Ui'
import type { PersonalAssistantTab } from '../../hooks/useHashRoute'
import { JobsPanel } from '../../modules/jobs/ui'
import { PERSONAL_ASSISTANT_TYPE_ID } from '../../schemas/agentType.schema'
import { apiGet, apiPost } from '../../utils/api'
import { GmailConnectionCard } from './GmailConnectionCard/GmailConnectionCard'

type ConversationSummary = {
  id: string
  typeId: string
  title: string
  updatedAt: string
  unread?: boolean
  workingSince?: string
}

const panelTabs: {
  id: PersonalAssistantTab
  label: string
  href: string
  Icon: typeof BriefcaseIcon
}[] = [
  { id: 'jobs', label: 'Jobs', href: '#/personal-assistant', Icon: BriefcaseIcon },
  {
    id: 'connections',
    label: 'Connections',
    href: '#/personal-assistant/connections',
    Icon: PlugIcon,
  },
]

/**
 * Global Personal Assistant page accessed from the Homepage: chat is always
 * fixed in the left sidebar (like a project's Agents rail) while Jobs and
 * Connections live in the main pane on the right.
 */
export function PersonalAssistantPage(props: {
  tab: PersonalAssistantTab
  conversationId?: string
  onNavigate: (to: string) => void
}) {
  const { data, mutate } = useSWR<{ conversations: ConversationSummary[] }>(
    '/api/agent-conversations',
    (path: string) => apiGet<{ conversations: ConversationSummary[] }>({ path }),
    { refreshInterval: 3000 },
  )
  const conversations = (data?.conversations ?? []).filter(
    (item) => item.typeId === PERSONAL_ASSISTANT_TYPE_ID,
  )
  const [selectedId, setSelectedId] = useState<string | null>(
    props.conversationId ?? null,
  )
  const [creating, setCreating] = useState(false)

  useEffect(() => {
    if (props.conversationId) setSelectedId(props.conversationId)
  }, [props.conversationId])

  useEffect(() => {
    if (!selectedId && conversations[0]) setSelectedId(conversations[0].id)
  }, [selectedId, conversations])

  const selectedConversation = conversations.find((item) => item.id === selectedId)

  const openChat = (conversationId: string): void => {
    setSelectedId(conversationId)
    const base =
      props.tab === 'connections'
        ? '#/personal-assistant/connections'
        : '#/personal-assistant'
    props.onNavigate(`${base}?conversation=${encodeURIComponent(conversationId)}`)
  }

  const startNewChat = async (): Promise<void> => {
    setCreating(true)
    try {
      const { conversation } = await apiPost<{ conversation: { id: string } }>({
        path: '/api/agent-conversations',
        body: { typeId: PERSONAL_ASSISTANT_TYPE_ID },
      })
      await mutate()
      openChat(conversation.id)
    } finally {
      setCreating(false)
    }
  }

  return (
    <div className='flex h-full min-h-screen flex-col bg-background text-foreground'>
      <AppPageHeader page='personal-assistant' />
      <div className='flex min-h-0 flex-1 overflow-hidden'>
        {/* Fixed left Chat sidebar */}
        <aside className='flex w-[420px] max-w-[45vw] shrink-0 flex-col border-r border-border bg-background'>
          <div className='flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border px-3'>
            {conversations.length > 0 ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant='ghost'
                    size='sm'
                    className='min-w-0 max-w-[260px] justify-start gap-1.5 px-2'
                  >
                    <MessageSquareIcon className='size-3.5 shrink-0 text-muted-foreground' />
                    <span className='truncate'>
                      {selectedConversation?.title ?? 'Conversations'}
                    </span>
                    <ChevronDownIcon className='size-3.5 shrink-0 text-muted-foreground' />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align='start'
                  className='max-h-80 w-72 overflow-y-auto'
                >
                  {conversations.map((conversation) => (
                    <DropdownMenuItem
                      key={conversation.id}
                      onSelect={() => openChat(conversation.id)}
                      className='flex items-center justify-between gap-2'
                    >
                      <span className='truncate'>{conversation.title}</span>
                      {conversation.workingSince ? (
                        <Badge variant='secondary'>Working</Badge>
                      ) : conversation.unread ? (
                        <Badge>New</Badge>
                      ) : null}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <span className='inline-flex items-center gap-1.5 px-1 text-xs font-medium text-muted-foreground'>
                <MessageSquareIcon className='size-3.5' />
                Chat
              </span>
            )}
            <Button
              size='sm'
              variant='outline'
              onClick={() => void startNewChat()}
              disabled={creating}
            >
              <PlusIcon data-icon='inline-start' />
              New chat
            </Button>
          </div>
          <div className='flex min-h-0 flex-1 flex-col p-4'>
            {selectedId ? (
              <AgentConversationPane
                key={selectedId}
                conversationId={selectedId}
                autoFocus
                onSettled={() => void mutate()}
              />
            ) : (
              <div className='flex flex-1 items-center justify-center p-6'>
                <EmptyState
                  icon={<SparklesIcon className='size-6' />}
                  title='Personal Assistant'
                  body='Chat across all your registered projects, ask about your Gmail, or run scheduled Jobs.'
                  action={
                    <Button onClick={() => void startNewChat()} disabled={creating}>
                      <PlusIcon data-icon='inline-start' />
                      Start a conversation
                    </Button>
                  }
                />
              </div>
            )}
          </div>
        </aside>

        {/* Right main workspace: Jobs & Connections */}
        <div className='flex min-w-0 flex-1 flex-col'>
          <Tabs
            value={props.tab}
            onValueChange={(value) => {
              const target = panelTabs.find((item) => item.id === value)
              if (target) props.onNavigate(target.href)
            }}
            className='gap-0'
          >
            <div className='flex h-11 shrink-0 items-center border-b border-border px-4 sm:px-6'>
              <PanelTabList animated aria-label='Personal Assistant sections'>
                {panelTabs.map(({ id, label, Icon }) => (
                  <PanelTabTrigger key={id} value={id}>
                    <Icon aria-hidden='true' className='size-3.5 shrink-0' />
                    {label}
                  </PanelTabTrigger>
                ))}
              </PanelTabList>
            </div>
          </Tabs>
          <div className='flex-1 overflow-y-auto'>
            {props.tab === 'connections' ? (
              <GmailConnectionCard />
            ) : (
              <JobsPanel onOpenConversation={openChat} />
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
