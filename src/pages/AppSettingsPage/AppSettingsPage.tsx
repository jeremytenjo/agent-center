import { useLayoutEffect, useState } from 'react'
import { ArrowLeftIcon } from 'lucide-react'
import { SWRConfig, mutate } from 'swr'

import { ProviderScopeProvider } from '../../components/ProviderScope/ProviderScope'
import { Button } from '../../components/ui/button'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '../../components/ui/empty'
import { Skeleton } from '../../components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs'
import type { AppSettingsTab, DebugSection } from '../../hooks/useHashRoute'
import { withAgentCenterParams } from '../../lib/agentFeatureUrl'
import { setActiveProviderScope } from '../../lib/providerScope/providerScope'
import { AgentModelsPage } from '../AgentModelsPage/AgentModelsPage'
import { useProviderSource } from '../AgentSettingsPage/ProviderSourceSettings/ProviderSourceSettings'
import { DebugSettings } from './DebugSettings/DebugSettings'

const APP_SETTINGS_TABS: { id: AppSettingsTab; label: string }[] = [
  { id: 'ai-providers', label: 'AI Providers' },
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
  onProjects: () => void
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
          /^\/api\/(agent-models|codex-accounts|claude-account|provider-source)/.test(key),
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
        onProjects={props.onProjects}
      />
    </SWRConfig>
  )
}

function AppSettingsContent(props: {
  tab: AppSettingsTab
  section?: DebugSection
  onProjects: () => void
}) {
  const { data, error } = useProviderSource()
  const [headerActions, setHeaderActions] = useState<HTMLDivElement | null>(null)
  const debug = props.tab === 'debug'
  return (
    <div
      className={
        window.agentCenterDesktop
          ? 'h-full overflow-y-auto bg-background text-foreground'
          : 'min-h-screen bg-background text-foreground'
      }
    >
      <header className='border-b border-border'>
        <div className='flex w-full items-center gap-3 px-6 py-4'>
          <Button variant='ghost' size='sm' onClick={props.onProjects}>
            <ArrowLeftIcon data-icon='inline-start' />
            Projects
          </Button>
        </div>
      </header>
      <main className='mx-auto flex w-full max-w-5xl flex-col gap-6 px-6 py-8'>
        <Tabs
          value={props.tab}
          onValueChange={(value) => {
            if (!APP_SETTINGS_TABS.some((tab) => tab.id === value)) return
            window.location.hash = withAgentCenterParams(`#/settings/${value}`)
          }}
          className='gap-6'
        >
          <div className='flex flex-col gap-4 border-b border-border pb-4'>
            <div className='flex flex-wrap items-start justify-between gap-4'>
              <div className='flex flex-col gap-1.5'>
                <h1 className='text-2xl font-semibold tracking-tight sm:text-3xl'>
                  Agent Center settings
                </h1>
                <p className='max-w-xl text-pretty text-sm text-foreground/75'>
                  {debug
                    ? 'Inspect running project servers and processes on this machine.'
                    : 'Shared provider accounts and model defaults across projects.'}
                </p>
              </div>
              {!debug ? (
                <div
                  ref={setHeaderActions}
                  className='flex shrink-0 items-center gap-2'
                />
              ) : null}
            </div>
            <TabsList variant='pill' className='h-auto w-full justify-start sm:w-fit'>
              {APP_SETTINGS_TABS.map((tab) => (
                <TabsTrigger
                  key={tab.id}
                  value={tab.id}
                  className='h-auto min-h-9 rounded-lg px-4 py-1.5'
                >
                  {tab.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
          <TabsContent value='ai-providers' className='flex flex-col gap-8'>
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
              <Skeleton className='h-40 w-full' />
            ) : data.scope !== 'global' ? (
              <Empty>
                <EmptyHeader>
                  <EmptyTitle>Agent Center accounts need the desktop app</EmptyTitle>
                  <EmptyDescription className='text-pretty'>
                    Accounts shared by every project are available when Agent Center runs
                    as the desktop app.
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
          </TabsContent>
          <TabsContent value='debug' className='flex flex-col gap-6'>
            <DebugSettings section={props.section ?? 'terminal-processes'} />
          </TabsContent>
        </Tabs>
      </main>
    </div>
  )
}
