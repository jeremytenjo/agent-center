import useSWR from 'swr'
import { Smartphone } from 'lucide-react'

import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '../../../../components/ui/empty'
import { Skeleton } from '../../../../components/ui/skeleton'
import { ErrorState } from '../../../../components/ui/Ui'
import { setApiBase } from '../../../../utils/api'
import {
  projectApiBase,
  readPhoneProjects,
  readPhoneSession,
} from '../gatewayApi/gatewayApi'
import { PhoneBottomTabs } from '../PhoneBottomTabs/PhoneBottomTabs'
import { PhoneConversation } from '../PhoneConversation/PhoneConversation'
import { PhoneConversations } from '../PhoneConversations/PhoneConversations'
import { PhoneEmail } from '../PhoneEmail/PhoneEmail'
import { PhoneFeature } from '../PhoneFeature/PhoneFeature'
import { PhoneFeatureAgent } from '../PhoneFeatureAgent/PhoneFeatureAgent'
import { PhoneFeatures } from '../PhoneFeatures/PhoneFeatures'
import { PhoneHq } from '../PhoneHq/PhoneHq'
import { PhoneHqPage } from '../PhoneHqPage/PhoneHqPage'
import { PhonePairing } from '../PhonePairing/PhonePairing'
import { PhonePersonalAssistant } from '../PhonePersonalAssistant/PhonePersonalAssistant'
import { PhoneProjects } from '../PhoneProjects/PhoneProjects'
import { PhoneSettings } from '../PhoneSettings/PhoneSettings'
import { usePhoneRoute } from '../phoneRoute/phoneRoute'

/** The phone app: pairing, then projects → conversations → one conversation. */
export function PhoneApp() {
  const { route } = usePhoneRoute()
  const session = useSWR('/gateway/session', readPhoneSession, {
    revalidateOnFocus: true,
  })
  const projectId = 'projectId' in route ? route.projectId : null
  const isPersonal = route.name === 'personal' || route.name === 'personalConversation'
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
      <div className='flex flex-col gap-2 p-3 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)]'>
        <Skeleton className='h-10 rounded-xl' />
        <Skeleton className='h-14 rounded-xl' />
        <Skeleton className='h-14 rounded-xl' />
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
  if (route.name === 'personal')
    return (
      <>
        <PhonePersonalAssistant tab={route.tab} />
        <PhoneBottomTabs active='personal' />
      </>
    )
  if (route.name === 'email')
    return (
      <>
        <PhoneEmail />
        <PhoneBottomTabs active='email' />
      </>
    )
  if (route.name === 'settings')
    return (
      <>
        <PhoneSettings deviceName={session.data.device?.name} />
        <PhoneBottomTabs active='settings' />
      </>
    )
  if (projectId) return <ProjectScreen projectId={projectId} route={route} />
  return (
    <>
      <PhoneProjects />
      <PhoneBottomTabs active='projects' />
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
  const { route } = props
  if (route.name === 'conversation')
    return (
      <PhoneConversation
        key={route.conversationId}
        projectId={props.projectId}
        conversationId={route.conversationId}
      />
    )
  if (route.name === 'featureAgent')
    return (
      <PhoneFeatureAgent
        key={`${route.featureId}/${route.agentId}`}
        projectId={props.projectId}
        featureId={route.featureId}
        agentId={route.agentId}
      />
    )
  if (route.name === 'feature')
    return <PhoneFeature projectId={props.projectId} featureId={route.featureId} />
  if (route.name === 'hqPage')
    return (
      <PhoneHqPage key={route.pageId} projectId={props.projectId} pageId={route.pageId} />
    )
  if (route.name === 'project' && route.tab === 'hq')
    return <PhoneHq projectId={props.projectId} projectName={projectName} />
  if (route.name === 'project' && route.tab === 'features')
    return <PhoneFeatures projectId={props.projectId} projectName={projectName} />
  return <PhoneConversations projectId={props.projectId} projectName={projectName} />
}
