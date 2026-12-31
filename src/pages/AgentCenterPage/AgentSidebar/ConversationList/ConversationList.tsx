import { PlusIcon, WrenchIcon } from 'lucide-react'
import { Button } from '../../../../components/ui/button'
import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import { phoneListColumn } from '../../../../app/shells/PhoneLayout/phoneInsets'
import { usePhoneLayout } from '../../../../utils/host/host/usePhoneLayout'
import { cn } from 'cn'
import { PinnedConversationSections } from '../../../../modules/conversations/ui/ConversationSection/ConversationSection'
import { ConversationSearchInput } from '../../../../modules/conversations/ui/ConversationSearchInput/ConversationSearchInput'
import { handleSearchNavigation } from '../../../../utils/navigation/searchNavigation/searchNavigation'
import {
  AgentTypeFilterEmpty,
  SettledConversationList,
} from '../AgentTypeFilter/AgentTypeFilter'
import { ScheduledAgentsEmpty } from '../ScheduledAgentsEmpty/ScheduledAgentsEmpty'
import { SCHEDULED_AGENT_TYPE_ID } from '../../../../modules/scheduledAgents/core/scheduledAgentType/scheduledAgentType'
import { AgentConversationErrors } from '../AgentConversationErrors/AgentConversationErrors'
import type { AgentSidebarModel } from '../useAgentSidebarModel/useAgentSidebarModel'

export function ConversationList({ model }: { model: AgentSidebarModel }) {
  const {
    search,
    setSearch,
    actionError,
    setup,
    props,
    setupProvider,
    startingSetup,
    startSetup,
    typeFilter,
    agentConversations,
    renderConversationRow,
    conversationEntries,
    allConversationEntries,
    openNewAgent,
    renderConversationEntry,
  } = model
  // On a phone the rail around the list scrolls, under the floating bars.
  const phone = usePhoneLayout()
  const listScroll = phoneListColumn(phone)
  return (
    <div
      className={cn('flex flex-col gap-3', phone ? 'shrink-0' : 'min-h-0 flex-1')}
      onKeyDown={handleSearchNavigation}
    >
      <ConversationSearchInput value={search} onChange={setSearch} />
      {actionError ? <ErrorMessage size='sm' message={actionError} /> : null}
      {setup.needsSetup && !props.docked && !props.hideSetupBanner ? (
        <div className='rounded-xl border border-warning/30 bg-warning/10 p-3'>
          <div className='flex items-start gap-2'>
            <WrenchIcon
              aria-hidden='true'
              className='mt-0.5 size-3.5 shrink-0 text-warning'
            />
            <div className='min-w-0 flex-1'>
              <p className='text-xs font-medium'>Set up this project</p>
              <p className='mt-0.5 text-[11px] text-muted-foreground'>
                {setup.issues.length === 1
                  ? setup.issues[0]?.title
                  : `${setup.issues.length} setup issues found`}
              </p>
            </div>
          </div>
          {setupProvider.loading ? null : setupProvider.ready ? (
            <Button
              type='button'
              variant='outline'
              size='sm'
              className='mt-2 w-full'
              disabled={startingSetup}
              onClick={() => void startSetup()}
            >
              {startingSetup ? 'Starting…' : 'Chat with setup agent'}
            </Button>
          ) : (
            <div className='mt-2 flex flex-col gap-1.5'>
              <p className='text-[11px] text-muted-foreground'>
                Add an AI provider to chat with the setup agent.
              </p>
              <Button asChild variant='outline' size='sm' className='w-full'>
                <a href='#/agent-center/settings/general'>Add AI provider</a>
              </Button>
            </div>
          )}
        </div>
      ) : null}
      {search && typeFilter.listedCount > 0 ? (
        <button
          type='button'
          className='self-end px-0.5 text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground'
          onClick={() => setSearch('')}
        >
          Clear
        </button>
      ) : null}
      {/* Runs to the rail's bottom edge, with room after the last row. */}
      <div className={cn('-mb-4 flex flex-col gap-3 pr-0.5 pb-4', listScroll.list)}>
        <AgentConversationErrors data={agentConversations} />
        {typeFilter.status === 'settled' ? (
          <SettledConversationList
            filter={typeFilter}
            search={search}
            renderRow={renderConversationRow}
          />
        ) : conversationEntries.length === 0 ? (
          typeFilter.active?.id === SCHEDULED_AGENT_TYPE_ID &&
          !typeFilter.hasScheduled &&
          !search ? (
            <ScheduledAgentsEmpty />
          ) : typeFilter.active && allConversationEntries.length > 0 ? (
            <AgentTypeFilterEmpty
              active={typeFilter.active}
              status='active'
              search={search}
              onShowAll={() => typeFilter.select(null)}
            />
          ) : search ? (
            <div className='flex flex-1 flex-col items-center justify-center gap-2 py-8 text-center'>
              <p className='text-sm text-muted-foreground'>
                No conversations match “{search}”.
              </p>
              <Button variant='outline' size='sm' onClick={() => setSearch('')}>
                Clear search
              </Button>
            </div>
          ) : (
            <div className='flex flex-1 flex-col items-center justify-center gap-2 py-8 text-center'>
              <p className='text-sm text-muted-foreground'>No active conversations.</p>
              <p className='text-xs text-muted-foreground'>Start one with New Agent.</p>
              <Button variant='outline' size='sm' onClick={openNewAgent}>
                <PlusIcon aria-hidden='true' />
                New Agent
              </Button>
            </div>
          )
        ) : (
          <PinnedConversationSections
            items={conversationEntries}
            isPinned={(entry) => entry.pinned}
            label='Conversations'
            renderItem={renderConversationEntry}
          />
        )}
      </div>
    </div>
  )
}
