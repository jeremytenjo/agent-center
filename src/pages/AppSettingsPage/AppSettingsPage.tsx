import { SectionErrorBoundary } from '../../components/ui/SectionErrorBoundary/SectionErrorBoundary'
import { useLayoutEffect, useState } from 'react'
import { SWRConfig, mutate } from 'swr'

import { ProviderScopeProvider } from '../../modules/providers/lib/useProviderScope/useProviderScope'
import { setActiveProviderScope } from '../../modules/providers/lib/providerScope/providerScope'
import { useGlobalHeaderActionsTarget } from '../../app/shells/GlobalShell/GlobalShell'
import { PageHeaderTabs } from '../../app/shells/PageHeader/PageHeader'
import { Card, CardContent, CardFooter, CardHeader } from '../../components/ui/card'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '../../components/ui/empty'
import { Skeleton } from '../../components/ui/skeleton'
import { Tabs, TabsContent } from '../../components/ui/tabs'
import type {
  AppSettingsTab,
  ContentStudioSection,
  DebugSection,
} from '../../app/routing/useHashRoute/useHashRoute'
import { withAgentCenterParams } from '../../utils/navigation/agentFeatureUrl/agentFeatureUrl'
import { ContentStudioSettings } from '../../modules/content/ui/SocialAccounts/ContentStudioSettings'
import { EmailSettings } from '../../modules/email/ui/EmailSettings/EmailSettings'
import { ProjectWheelSettings } from '../../modules/projectWheel/ui/ProjectWheelSettings/ProjectWheelSettings'
import { PhoneAccessSettings } from '../../modules/phoneAccess/ui/PhoneAccessSettings/PhoneAccessSettings'
import { PhoneDeviceSettings } from '../../modules/phoneAccess/ui/PhoneDeviceSettings/PhoneDeviceSettings'
import { PhoneHostUpdate } from '../../modules/phoneAccess/ui/PhoneDeviceSettings/PhoneHostUpdate'
import { AgentModelsPage } from '../AgentModelsPage/AgentModelsPage'
import { AgentModelsSkeleton } from '../AgentModelsPage/AgentModelsSkeleton/AgentModelsSkeleton'
import { AgentTypesPage } from '../AgentTypesPage/AgentTypesPage'
import { AgentTypeDetailPage } from '../AgentTypeDetailPage/AgentTypeDetailPage'
import { useProviderSource } from '../AgentSettingsPage/ProviderSourceSettings/ProviderSourceSettings'
import { DebugSettings } from './DebugSettings/DebugSettings'
import { ComputerUseSetting } from './ComputerUseSetting/ComputerUseSetting'
import { KeepAwakeSetting } from './KeepAwakeSetting/KeepAwakeSetting'
import { desktopBridge } from '../../utils/host/host/host'
import { gatewayScope } from '../../utils/host/host/gatewayScope'
import { useHostCapability } from '../../utils/host/host/hostCapabilities'
import { usePhoneLayout } from '../../utils/host/host/usePhoneLayout'
import { cn } from 'cn'
import { phonePageScroller } from '../../app/shells/PhoneLayout/phoneInsets'

const APP_SETTINGS_TABS: { id: AppSettingsTab; label: string }[] = [
  { id: 'ai-providers', label: 'AI Providers' },
  { id: 'agent-types', label: 'Agent Types' },
  { id: 'content-studio', label: 'Content Studio' },
  { id: 'permissions', label: 'Permissions' },
  { id: 'project-wheel', label: 'Project Wheel' },
  { id: 'phone-access', label: 'Phone Access' },
  { id: 'email', label: 'Email' },
  { id: 'debug', label: 'Debug' },
]

/**
 * Agent Center settings that apply across projects. Its provider requests
 * target the global accounts from any window, with a cache of their own so
 * the project's provider data is never mixed in.
 */
export function AppSettingsPage(props: {
  tab: AppSettingsTab
  section?: DebugSection
  contentStudioSection?: ContentStudioSection
  typeId?: string
  onTabChange?: (tab: AppSettingsTab) => void
  onDebugSectionChange?: (section: DebugSection) => void
  onContentStudioSectionChange?: (section: ContentStudioSection) => void
  onSelectType?: (typeId: string | null) => void
}) {
  const [ready, setReady] = useState(false)
  useLayoutEffect(() => {
    setActiveProviderScope('global')
    setReady(true)
    return () => {
      setActiveProviderScope('project')
      // Anything that loaded provider data while this page was open reloads it.
      void mutate(
        (key) =>
          typeof key === 'string' &&
          /^\/api\/(agent-models|agent-types|codex-accounts|claude-account|provider-source)/.test(
            key,
          ),
      )
      window.dispatchEvent(new Event('agent-models-changed'))
    }
  }, [])
  if (!ready) return null
  return (
    <SWRConfig value={{ provider: () => new Map() }}>
      <AppSettingsContent
        tab={props.tab}
        {...(props.section ? { section: props.section } : {})}
        {...(props.contentStudioSection
          ? { contentStudioSection: props.contentStudioSection }
          : {})}
        {...(props.typeId ? { typeId: props.typeId } : {})}
        onTabChange={props.onTabChange}
        onDebugSectionChange={props.onDebugSectionChange}
        onContentStudioSectionChange={props.onContentStudioSectionChange}
        onSelectType={props.onSelectType}
      />
    </SWRConfig>
  )
}

function AppSettingsContent(props: {
  tab: AppSettingsTab
  section?: DebugSection
  contentStudioSection?: ContentStudioSection
  typeId?: string
  onTabChange?: (tab: AppSettingsTab) => void
  onDebugSectionChange?: (section: DebugSection) => void
  onContentStudioSectionChange?: (section: ContentStudioSection) => void
  onSelectType?: (typeId: string | null) => void
}) {
  const headerActions = useGlobalHeaderActionsTarget()
  const phone = usePhoneLayout()
  const isPhoneGateway = Boolean(gatewayScope())
  const canManageProviders = useHostCapability('providerAccounts')
  const canManageEmail = useHostCapability('email.manage')
  // Permissions and Project Wheel configure the Mac itself (macOS prompts,
  // global shortcuts), so a phone has nothing to set there.
  const settingsTabs = isPhoneGateway
    ? APP_SETTINGS_TABS.filter(
        ({ id }) =>
          id !== 'permissions' &&
          id !== 'project-wheel' &&
          (id !== 'ai-providers' || canManageProviders) &&
          (id !== 'email' || canManageEmail),
      )
    : APP_SETTINGS_TABS
  const tab = settingsTabs.some((item) => item.id === props.tab)
    ? props.tab
    : 'phone-access'
  const { data, error } = useProviderSource({
    enabled: !isPhoneGateway || canManageProviders,
  })
  const Content = phone ? 'div' : 'main'
  const phoneAccess = tab === 'phone-access'
  return (
    <div
      className={cn(
        '@container flex flex-col bg-background text-foreground',
        phonePageScroller(phone),
      )}
    >
      <Content>
        <Tabs
          value={tab}
          onValueChange={(value) => {
            if (!settingsTabs.some((tab) => tab.id === value)) return
            if (props.onTabChange) {
              props.onTabChange(value as AppSettingsTab)
              return
            }
            window.location.hash = withAgentCenterParams(`#/settings/${value}`)
          }}
          className='gap-0'
        >
          <PageHeaderTabs label='Agent Center settings sections' tabs={settingsTabs} />
          <div className='mx-auto flex w-full max-w-5xl flex-col gap-6 p-4 @[580px]:p-6'>
            {isPhoneGateway && !phoneAccess ? (
              <SectionErrorBoundary label='Host update'>
                <PhoneHostUpdate />
              </SectionErrorBoundary>
            ) : null}
            <TabsContent value='ai-providers' className='flex flex-col gap-8'>
              <SectionErrorBoundary label='AI Providers'>
                {error ? (
                  <Empty>
                    <EmptyHeader>
                      <EmptyTitle>Could not load the provider accounts</EmptyTitle>
                      <EmptyDescription>
                        {error instanceof Error ? error.message : String(error)}
                      </EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                ) : !data ? (
                  <div className='flex flex-col gap-8'>
                    <AgentModelsSkeleton view='ai-providers' />
                    <AgentModelsSkeleton view='defaults' />
                  </div>
                ) : data.scope !== 'global' ? (
                  <Empty>
                    <EmptyHeader>
                      <EmptyTitle>Agent Center accounts need the desktop app</EmptyTitle>
                      <EmptyDescription className='text-pretty'>
                        Accounts shared by every project are available when Agent Center
                        runs as the desktop app.
                      </EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                ) : (
                  <ProviderScopeProvider value='global'>
                    <AgentModelsPage
                      view='ai-providers'
                      headerActionsTarget={headerActions}
                    />
                    <AgentModelsPage view='defaults' />
                  </ProviderScopeProvider>
                )}
              </SectionErrorBoundary>
            </TabsContent>
            <TabsContent value='agent-types' className='flex flex-col gap-6'>
              <SectionErrorBoundary label='Agent Types' resetKey={props.typeId}>
                {error ? null : !data ? (
                  <AgentTypesLoading detail={Boolean(props.typeId)} />
                ) : data.scope !== 'global' ? (
                  <Empty>
                    <EmptyHeader>
                      <EmptyTitle>Shared agent types need the desktop app</EmptyTitle>
                      <EmptyDescription className='text-pretty'>
                        Agent types shared by every project are available when Agent
                        Center runs as the desktop app. Each project can still define its
                        own.
                      </EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                ) : props.typeId ? (
                  <AgentTypeDetailPage
                    key={props.typeId}
                    typeId={props.typeId}
                    scope='global'
                    onBack={
                      props.onSelectType ? () => props.onSelectType?.(null) : undefined
                    }
                  />
                ) : (
                  <AgentTypesPage
                    scope='global'
                    onSelectType={
                      props.onSelectType
                        ? (typeId) => props.onSelectType?.(typeId)
                        : undefined
                    }
                  />
                )}
              </SectionErrorBoundary>
            </TabsContent>
            <DeviceSettingsTabs
              section={props.section}
              onDebugSectionChange={props.onDebugSectionChange}
              contentStudioSection={props.contentStudioSection}
              onContentStudioSectionChange={props.onContentStudioSectionChange}
              isPhoneGateway={isPhoneGateway}
            />
          </div>
        </Tabs>
      </Content>
    </div>
  )
}

function AgentTypesLoading(props: { detail: boolean }) {
  return props.detail ? (
    <div
      className='flex w-full flex-col gap-6'
      role='status'
      aria-label='Loading agent type'
    >
      <Skeleton aria-hidden='true' className='h-8 w-28 rounded-md' />
      <div aria-hidden='true' className='flex flex-col gap-2'>
        <div className='flex items-center gap-2'>
          <Skeleton className='h-8 w-48' />
          <Skeleton className='h-5 w-16 rounded-full' />
        </div>
        <Skeleton className='h-4 w-96 max-w-full' />
      </div>
      <Card aria-hidden='true' className='gap-0'>
        <CardHeader className='pb-3'>
          <Skeleton className='h-4 w-20' />
        </CardHeader>
        <CardContent className='flex flex-col gap-4'>
          <Skeleton className='h-4 w-5/6' />
          <dl className='grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2'>
            {[0, 1, 2, 3, 4, 5].map((item) => (
              <div key={item} className='flex flex-col gap-1.5'>
                <Skeleton className='h-3 w-24' />
                <Skeleton className='h-4 w-36' />
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>
      <Card aria-hidden='true' className='gap-0'>
        <CardHeader className='pb-3'>
          <Skeleton className='h-4 w-28' />
        </CardHeader>
        <CardContent className='flex flex-col gap-3'>
          <Skeleton className='h-3.5 w-3/4' />
          <Skeleton className='h-32 w-full rounded-lg' />
        </CardContent>
      </Card>
    </div>
  ) : (
    <div className='flex flex-col gap-6' role='status' aria-label='Loading agent types'>
      <div
        aria-hidden='true'
        className='flex flex-wrap items-start justify-between gap-3'
      >
        <div className='flex flex-col gap-1.5'>
          <Skeleton className='h-6 w-40' />
          <Skeleton className='h-4 w-96 max-w-full' />
        </div>
        <Skeleton className='h-9 w-24 rounded-md' />
      </div>
      <div aria-hidden='true' className='flex flex-col gap-3'>
        {[0, 1, 2].map((item) => (
          <Card key={item}>
            <CardHeader>
              <div className='flex items-center gap-2'>
                <Skeleton className='h-5 w-36' />
                <Skeleton className='h-5 w-16 rounded-full' />
              </div>
              <Skeleton className='h-4 w-3/4' />
            </CardHeader>
            <CardContent className='flex flex-col gap-2'>
              <div className='flex flex-wrap items-center gap-3'>
                <Skeleton className='h-8 w-44 rounded-md' />
                <Skeleton className='h-8 w-28 rounded-md' />
              </div>
              <Skeleton className='h-3.5 w-5/6' />
              <Skeleton className='h-3.5 w-2/3' />
            </CardContent>
            <CardFooter>
              <div className='flex items-center gap-2'>
                <Skeleton className='h-8 w-24 rounded-md' />
                <Skeleton className='h-8 w-16 rounded-md' />
              </div>
            </CardFooter>
          </Card>
        ))}
      </div>
    </div>
  )
}

function DeviceSettingsTabs(props: {
  isPhoneGateway: boolean
  section?: DebugSection
  contentStudioSection?: ContentStudioSection
  onDebugSectionChange?: (section: DebugSection) => void
  onContentStudioSectionChange?: (section: ContentStudioSection) => void
}) {
  return (
    <>
      <TabsContent value='content-studio' className='flex flex-col gap-6'>
        <SectionErrorBoundary label='Content Studio'>
          <ContentStudioSettings
            section={props.contentStudioSection}
            onSectionChange={props.onContentStudioSectionChange}
          />
        </SectionErrorBoundary>
      </TabsContent>
      <TabsContent value='permissions' className='flex flex-col gap-6'>
        <SectionErrorBoundary label='Permissions'>
          <ComputerUseSetting />
          <KeepAwakeSetting />
        </SectionErrorBoundary>
      </TabsContent>
      <TabsContent value='project-wheel' className='flex flex-col gap-6'>
        <SectionErrorBoundary label='Project Wheel'>
          {desktopBridge()?.projectWheelSettings ? (
            <ProjectWheelSettings />
          ) : (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>The Project Wheel needs the desktop app</EmptyTitle>
                <EmptyDescription className='text-pretty'>
                  Its global shortcut is available when Agent Center runs as the desktop
                  app.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </SectionErrorBoundary>
      </TabsContent>
      <TabsContent value='phone-access' className='flex flex-col gap-6'>
        <SectionErrorBoundary label='Phone Access'>
          {desktopBridge()?.phoneAccessStatus ? (
            <PhoneAccessSettings />
          ) : props.isPhoneGateway ? (
            <PhoneDeviceSettings />
          ) : (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>Phone access needs the desktop app</EmptyTitle>
                <EmptyDescription className='text-pretty'>
                  Agent Center serves the phone app when it runs as the desktop app.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </SectionErrorBoundary>
      </TabsContent>
      <TabsContent value='email' className='flex flex-col gap-6'>
        <SectionErrorBoundary label='Email'>
          <EmailSettings />
        </SectionErrorBoundary>
      </TabsContent>
      <TabsContent value='debug' className='flex flex-col gap-6'>
        <SectionErrorBoundary label='Debug'>
          <DebugSettings
            section={props.section ?? 'overview'}
            onSectionChange={props.onDebugSectionChange}
          />
        </SectionErrorBoundary>
      </TabsContent>
    </>
  )
}
