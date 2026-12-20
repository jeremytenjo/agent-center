import { useEffect, useState } from 'react'
import useSWR from 'swr'
import { Plus, Smartphone, X } from 'lucide-react'

import { GlassButton } from '../../../../../vendor/liquid-glass'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '../../../../components/ui/empty'
import { Skeleton } from '../../../../components/ui/skeleton'
import { ErrorState } from '../../../../components/ui/Ui'
import { cn } from '../../../../lib/utils'
import { setApiBase } from '../../../../utils/api'
import {
  projectApiBase,
  readPhoneProjects,
  readPhoneSession,
  reportPhonePresence,
} from '../gatewayApi/gatewayApi'
import { PhoneBottomTabs } from '../PhoneBottomTabs/PhoneBottomTabs'
import { PhoneConversation } from '../PhoneConversation/PhoneConversation'
import {
  PhoneConversations,
  usePhoneAgentTypeFilter,
} from '../PhoneConversations/PhoneConversations'
import { PhoneAgentTypeFilter } from '../PhoneAgentTypeFilter/PhoneAgentTypeFilter'
import { PhoneEmail } from '../PhoneEmail/PhoneEmail'
import { PhoneEmailCompose } from '../PhoneEmailCompose/PhoneEmailCompose'
import { PhoneEmailThread } from '../PhoneEmailThread/PhoneEmailThread'
import { PhoneFeature } from '../PhoneFeature/PhoneFeature'
import { PhoneFeatureAgent } from '../PhoneFeatureAgent/PhoneFeatureAgent'
import { PhoneFeatures } from '../PhoneFeatures/PhoneFeatures'
import { PhoneHeader } from '../PhoneHeader/PhoneHeader'
import { PhoneNotificationToast } from '../PhoneNotificationInbox/PhoneNotificationInbox'
import { PhoneHq } from '../PhoneHq/PhoneHq'
import { PhoneHqPage } from '../PhoneHqPage/PhoneHqPage'
import { PhonePairing } from '../PhonePairing/PhonePairing'
import { PhonePersonalAssistant } from '../PhonePersonalAssistant/PhonePersonalAssistant'
import { PhoneProjectTabs } from '../PhoneProjectTabs/PhoneProjectTabs'
import { PhoneProjects } from '../PhoneProjects/PhoneProjects'
import { PhoneSettings } from '../PhoneSettings/PhoneSettings'
import { phoneHref, usePhoneRoute, type PhoneMainTab } from '../phoneRoute/phoneRoute'
import { clearPhoneSwrCache, usePhoneEvents } from '../utils/phoneSwr/phoneSwr'

/** The phone app: pairing, then projects → conversations → one conversation. */
export function PhoneApp() {
  const { route } = usePhoneRoute()
  const session = useSWR('/gateway/session', readPhoneSession, {
    revalidateOnFocus: true,
  })
  const paired = Boolean(session.data?.paired)
  useEffect(() => {
    if (session.data && !session.data.paired) clearPhoneSwrCache()
  }, [session.data])
  useEffect(() => {
    if (!paired) return
    const sync = (): void => {
      reportPhonePresence({ active: document.visibilityState === 'visible' })
    }
    const leave = (): void => {
      reportPhonePresence({ active: false })
    }
    sync()
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') reportPhonePresence({ active: true })
    }, 15_000)
    document.addEventListener('visibilitychange', sync)
    window.addEventListener('focus', sync)
    window.addEventListener('pageshow', sync)
    window.addEventListener('pagehide', leave)
    return () => {
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', sync)
      window.removeEventListener('focus', sync)
      window.removeEventListener('pageshow', sync)
      window.removeEventListener('pagehide', leave)
      leave()
    }
  }, [paired])
  const projectId = 'projectId' in route ? route.projectId : null
  const isPersonal =
    route.name === 'personal' ||
    route.name === 'personalConversation' ||
    route.name === 'email' ||
    route.name === 'emailCompose' ||
    route.name === 'emailThread' ||
    route.name === 'emailAgent'
  const activeScope = !paired ? null : isPersonal ? 'personal' : projectId
  usePhoneEvents({ scope: activeScope })
  // The shared API helpers reach the open project (or Personal Assistant)
  // through the gateway. Set during render, because children fetch in effects
  // that run before ours.
  if (isPersonal) setApiBase('/personal')
  else if (projectId) setApiBase(projectApiBase(projectId))

  if (route.name === 'pair')
    return <PhonePairing code={route.code} onPaired={() => void session.mutate()} />
  if (session.error)
    return (
      <div className='p-3 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)]'>
        <ErrorState
          message={
            session.error instanceof Error ? session.error.message : String(session.error)
          }
          onRetry={() => void session.mutate()}
        />
      </div>
    )
  if (!session.data)
    return (
      <div className='flex min-h-dvh flex-col'>
        <header className='flex shrink-0 items-center gap-2 border-b bg-background px-3 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] pb-3'>
          <div className='flex min-w-0 flex-1 flex-col justify-center gap-1.5'>
            <Skeleton className='h-4 w-24' />
            <Skeleton className='h-3 w-20' />
          </div>
          <Skeleton className='size-11 shrink-0 rounded-full' />
        </header>
        <div className='flex flex-1 flex-col gap-2.5 p-3 pb-[calc(env(safe-area-inset-bottom,0px)+6rem)]'>
          {[0, 1, 2].map((index) => (
            <div
              key={index}
              className='flex min-h-16 items-center gap-3 rounded-xl border bg-card px-3.5 py-3'
            >
              <Skeleton className='size-9 shrink-0 rounded-lg' />
              <Skeleton className='h-4 w-36' />
            </div>
          ))}
        </div>
        <div
          aria-hidden='true'
          className='pointer-events-none fixed inset-x-0 bottom-0 z-20 flex justify-center pt-2 pr-[max(env(safe-area-inset-right,0px),0.75rem)] pb-[max(env(safe-area-inset-bottom,0px),0.75rem)] pl-[max(env(safe-area-inset-left,0px),0.75rem)]'
        >
          <div className='w-full max-w-sm'>
            <Skeleton className='h-14 w-full rounded-full' />
          </div>
        </div>
      </div>
    )
  if (!session.data.paired)
    return (
      <Empty className='min-h-dvh'>
        <EmptyHeader>
          <EmptyMedia variant='icon'>
            <Smartphone />
          </EmptyMedia>
          <EmptyTitle>Pair this phone with Agent Center</EmptyTitle>
          <EmptyDescription className='text-pretty'>
            On your Mac, open Agent Center settings, choose Phone Access, and scan the QR
            code with this phone.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  if (route.name === 'personalConversation')
    return (
      <PhoneConversation
        key={route.conversationId}
        projectId='personal'
        conversationId={route.conversationId}
        backHref='#/personal'
      />
    )
  if (route.name === 'emailAgent')
    return (
      <PhoneConversation
        key={route.conversationId}
        projectId='personal'
        conversationId={route.conversationId}
        backHref={phoneHref({
          name: 'emailThread',
          accountId: route.accountId,
          threadId: route.threadId,
        })}
      />
    )
  if (route.name === 'emailCompose')
    return (
      <PhoneEmailCompose
        key={route.accountId ?? 'default'}
        {...(route.accountId ? { accountId: route.accountId } : {})}
      />
    )
  if (route.name === 'emailThread')
    return (
      <PhoneEmailThread
        key={`${route.accountId}:${route.threadId}`}
        accountId={route.accountId}
        threadId={route.threadId}
      />
    )
  if (route.name === 'conversation')
    return (
      <PhoneConversation
        key={route.conversationId}
        projectId={route.projectId}
        conversationId={route.conversationId}
      />
    )
  if (route.name === 'featureAgent')
    return (
      <PhoneFeatureAgent
        key={`${route.featureId}/${route.agentId}`}
        projectId={route.projectId}
        featureId={route.featureId}
        agentId={route.agentId}
      />
    )

  const activeMainTab: PhoneMainTab =
    route.name === 'personal'
      ? 'personal'
      : route.name === 'email'
        ? 'email'
        : route.name === 'settings'
          ? 'settings'
          : 'projects'

  return (
    <>
      <PhoneNotificationToast enabled={paired} />
      {route.name === 'personal' ? (
        <PhonePersonalAssistant tab={route.tab} />
      ) : route.name === 'email' ? (
        <PhoneEmail />
      ) : route.name === 'settings' ? (
        <PhoneSettings deviceName={session.data.device?.name} />
      ) : projectId ? (
        <ProjectScreen projectId={projectId} route={route} />
      ) : (
        <PhoneProjects />
      )}
      <PhoneBottomTabs active={activeMainTab} />
    </>
  )
}

function ProjectScreen(props: {
  projectId: string
  route: ReturnType<typeof usePhoneRoute>['route']
}) {
  const projects = useSWR('/gateway/projects', readPhoneProjects)
  const projectName =
    projects.data?.projects.find((item) => item.id === props.projectId)?.name ?? 'Project'
  const [creating, setCreating] = useState(false)
  const [selectedType, setSelectedType] = useState<string | null>(null)
  const typeFilter = usePhoneAgentTypeFilter({
    projectId: props.projectId,
    selected: selectedType,
  })
  const { route } = props
  const tab = route.name === 'project' ? route.tab : 'conversations'

  useEffect(() => {
    setCreating(false)
  }, [props.projectId, tab])
  useEffect(() => {
    setSelectedType(null)
  }, [props.projectId])

  if (route.name === 'feature')
    return <PhoneFeature projectId={props.projectId} featureId={route.featureId} />
  if (route.name === 'hqPage')
    return (
      <PhoneHqPage key={route.pageId} projectId={props.projectId} pageId={route.pageId} />
    )

  const canCreate = tab === 'conversations' || tab === 'hq'
  const subtitle = tab === 'features' ? 'Features' : tab === 'hq' ? 'HQ' : 'Conversations'
  const createLabel =
    tab === 'hq'
      ? creating
        ? 'Close new page form'
        : 'New HQ page'
      : creating
        ? 'Close new conversation picker'
        : 'New conversation'

  return (
    <div className='flex min-h-dvh flex-col'>
      <PhoneHeader
        title={projectName}
        subtitle={subtitle}
        backHref='#/'
        action={
          canCreate ? (
            <>
              {tab === 'conversations' ? (
                <PhoneAgentTypeFilter
                  options={typeFilter.options}
                  active={typeFilter.active}
                  onSelect={setSelectedType}
                />
              ) : null}
              <GlassButton
                size='md'
                material={creating ? 'clear' : 'tinted'}
                icon={creating ? <X /> : <Plus />}
                aria-label={createLabel}
                aria-expanded={creating}
                className={cn(
                  'size-11 touch-manipulation !px-0',
                  creating ? '' : 'bg-primary text-primary-foreground',
                )}
                onClick={() => setCreating((open) => !open)}
              />
            </>
          ) : undefined
        }
      />
      <PhoneProjectTabs projectId={props.projectId} tab={tab} />
      {tab === 'hq' ? (
        <PhoneHq
          projectId={props.projectId}
          creating={creating}
          onCloseCreate={() => setCreating(false)}
        />
      ) : tab === 'features' ? (
        <PhoneFeatures projectId={props.projectId} />
      ) : (
        <PhoneConversations
          projectId={props.projectId}
          creating={creating}
          onCloseCreate={() => setCreating(false)}
          typeFilter={typeFilter.active}
          onClearTypeFilter={() => setSelectedType(null)}
        />
      )}
    </div>
  )
}
