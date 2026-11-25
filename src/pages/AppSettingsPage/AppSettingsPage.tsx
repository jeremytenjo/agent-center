import { ArrowLeftIcon } from 'lucide-react'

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
import { AgentModelsPage } from '../AgentModelsPage/AgentModelsPage'
import { useProviderSource } from '../AgentSettingsPage/ProviderSourceSettings/ProviderSourceSettings'

export type AppSettingsTab = 'ai-providers'

const APP_SETTINGS_TABS: { id: AppSettingsTab; label: string }[] = [
  { id: 'ai-providers', label: 'AI Providers' },
]

/** Agent Center settings that apply across projects, opened from the projects screen. */
export function AppSettingsPage(props: { tab: AppSettingsTab; onProjects: () => void }) {
  const { data, error } = useProviderSource()
  return (
    <div
      className={
        window.agentCenterDesktop
          ? 'h-full overflow-y-auto bg-background text-foreground'
          : 'min-h-screen bg-background text-foreground'
      }
    >
      <header className='border-b border-border'>
        <div className='flex w-full items-center gap-3 px-6 py-5'>
          <Button variant='ghost' size='sm' onClick={props.onProjects}>
            <ArrowLeftIcon data-icon='inline-start' />
            Projects
          </Button>
        </div>
      </header>
      <main className='mx-auto flex w-full max-w-6xl flex-col gap-6 px-6 py-10'>
        <Tabs value={props.tab} className='gap-6'>
          <div className='flex flex-col gap-4 border-b border-border pb-2'>
            <div className='flex flex-col gap-2'>
              <h1 className='text-3xl font-medium'>Agent Center settings</h1>
              <p className='max-w-2xl text-pretty text-sm text-muted-foreground'>
                Accounts added here are the default for every project. A project can
                use them, share another project&apos;s accounts, or add its own in its
                project settings.
              </p>
            </div>
            <TabsList variant='pill' className='h-auto w-full justify-start sm:w-fit'>
              {APP_SETTINGS_TABS.map((tab) => (
                <TabsTrigger
                  key={tab.id}
                  value={tab.id}
                  className='h-auto min-h-10 rounded-lg px-4 py-2'
                >
                  {tab.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
          <TabsContent value='ai-providers' className='flex flex-col gap-6'>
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
                  <EmptyTitle>Open Agent Center settings from the projects screen</EmptyTitle>
                  <EmptyDescription className='text-pretty'>
                    Agent Center accounts are managed in the desktop app&apos;s projects
                    screen. This window is managing a project.
                  </EmptyDescription>
                </EmptyHeader>
                <Button variant='outline' onClick={props.onProjects}>
                  Go to Projects
                </Button>
              </Empty>
            ) : (
              <ProviderScopeProvider value='global'>
                <AgentModelsPage view='ai-providers' />
              </ProviderScopeProvider>
            )}
          </TabsContent>
        </Tabs>
      </main>
    </div>
  )
}
