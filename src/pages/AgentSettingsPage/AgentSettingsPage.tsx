import { useEffect } from 'react'
import { LayoutGroup, MotionConfig, motion } from 'motion/react'

import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs'
import { withAgentCenterParams } from '../../lib/agentFeatureUrl'
import { AgentModelsPage } from '../AgentModelsPage/AgentModelsPage'
import { KeyboardShortcutsSettings } from './KeyboardShortcutsSettings'
import { ProjectConfigSettings } from './ProjectConfigSettings/ProjectConfigSettings'
import { ProjectLogoSettings } from './ProjectLogoSettings/ProjectLogoSettings'
import { SetupAssistantSettings } from './SetupAssistantSettings/SetupAssistantSettings'
import { ProjectSetupBanner } from '../../components/ProjectSetup/ProjectSetupBanner'

export type AgentSettingsTab = 'ai-providers' | 'defaults' | 'shortcuts'

const SETTINGS_TABS: { id: AgentSettingsTab; label: string }[] = [
  { id: 'defaults', label: 'Defaults' },
  { id: 'ai-providers', label: 'AI Providers' },
  { id: 'shortcuts', label: 'Keyboard Shortcuts' },
]

export function AgentSettingsPage(props: { tab: AgentSettingsTab }) {
  useEffect(() => {
    const scroller = document.querySelector<HTMLElement>('[data-project-scroll]')
    if (scroller) scroller.scrollTop = 0
  }, [props.tab])
  return (
    <div className='mx-auto flex w-full max-w-6xl flex-col gap-6'>
      <Tabs
        value={props.tab}
        onValueChange={(value) => {
          if (!SETTINGS_TABS.some((tab) => tab.id === value)) return
          window.location.hash = withAgentCenterParams(
            `#/agent-center/settings/${value as AgentSettingsTab}`,
          )
        }}
        className='gap-6'
      >
        <div className='sticky top-0 z-20 flex flex-col gap-4 border-b border-border bg-background pb-2'>
          <div className='flex flex-col gap-2'>
            {window.agentCenterDesktop ? null : (
              <nav
                aria-label='Breadcrumb'
                className='flex items-center gap-1.5 text-xs text-muted-foreground'
              >
                <a
                  href='#/'
                  className='rounded-sm transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none'
                >
                  Project
                </a>
                <span aria-hidden='true'>/</span>
                <span aria-current='page' className='text-foreground'>
                  Settings
                </span>
              </nav>
            )}
            <h1 className='text-3xl font-medium'>Project settings</h1>
            <p className='max-w-2xl text-pretty text-sm text-muted-foreground'>
              Configure the project file, providers, models, defaults, and keyboard
              shortcuts used by this project.
            </p>
          </div>
          {window.agentCenterDesktop ? null : <ProjectSetupBanner />}
          <MotionConfig reducedMotion='user'>
            <LayoutGroup id='agent-settings-tabs'>
              <TabsList variant='pill' className='h-auto w-full justify-start sm:w-fit'>
                {SETTINGS_TABS.map((tab) => (
                  <TabsTrigger
                    key={tab.id}
                    value={tab.id}
                    className='group/tab relative h-auto min-h-10 flex-1 rounded-lg border-transparent px-4 py-2 data-active:border-transparent data-active:bg-transparent focus-visible:border-transparent focus-visible:ring-0 focus-visible:outline-none dark:data-active:border-transparent dark:data-active:bg-transparent'
                  >
                    {props.tab === tab.id ? (
                      <motion.span
                        layoutId='settings-selected-tab'
                        className='pointer-events-none absolute inset-0 rounded-lg bg-secondary shadow-sm'
                        initial={false}
                        transition={{ duration: 0.18, ease: 'easeInOut' }}
                        aria-hidden='true'
                      />
                    ) : null}
                    <span className='relative z-10'>{tab.label}</span>
                  </TabsTrigger>
                ))}
              </TabsList>
            </LayoutGroup>
          </MotionConfig>
        </div>
        <TabsContent value='ai-providers'>
          <AgentModelsPage view='ai-providers' />
        </TabsContent>
        <TabsContent value='defaults' className='flex flex-col gap-6'>
          <SetupAssistantSettings />
          <ProjectConfigSettings />
          <ProjectLogoSettings />
          <AgentModelsPage view='defaults' />
        </TabsContent>
        <TabsContent value='shortcuts'>
          <KeyboardShortcutsSettings />
        </TabsContent>
      </Tabs>
    </div>
  )
}
