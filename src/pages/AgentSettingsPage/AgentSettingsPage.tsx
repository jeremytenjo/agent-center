import { useEffect } from 'react'
import { LayoutGroup, MotionConfig, motion } from 'motion/react'
import useSWR from 'swr'

import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs'
import type { ProjectConfigView } from '../../schemas/projectConfig.schema'
import { apiGet } from '../../utils/api'
import { withAgentCenterParams } from '../../lib/agentFeatureUrl'
import { AgentModelsPage } from '../AgentModelsPage/AgentModelsPage'
import { DangerZoneSettings } from './DangerZoneSettings/DangerZoneSettings'
import { KeyboardShortcutsSettings } from './KeyboardShortcutsSettings'
import {
  ProjectConfigHeaderActions,
  ProjectConfigSettings,
} from './ProjectConfigSettings/ProjectConfigSettings'
import { OpenProjectFolderButton } from './OpenProjectFolderButton/OpenProjectFolderButton'
import {
  ProviderSourceSettings,
  useProviderSource,
} from './ProviderSourceSettings/ProviderSourceSettings'
import { ProjectSetupBanner } from '../../components/ProjectSetup/ProjectSetupBanner'

export type AgentSettingsTab = 'general' | 'config' | 'shortcuts' | 'danger'

const SETTINGS_TABS: { id: AgentSettingsTab; label: string }[] = [
  { id: 'general', label: 'General' },
  { id: 'config', label: 'Project Configuration' },
  { id: 'shortcuts', label: 'Keyboard Shortcuts' },
  { id: 'danger', label: 'Danger Zone' },
]

export function AgentSettingsPage(props: { tab: AgentSettingsTab }) {
  const { data: providerSource } = useProviderSource()
  const { data: projectConfig } = useSWR<ProjectConfigView>(
    props.tab === 'config' ? '/api/project/config' : null,
    (path: string) => apiGet<ProjectConfigView>({ path }),
  )
  const configFile = projectConfig?.file ?? 'agent-center.config.ts'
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
        <div className='flex flex-col gap-4 border-b border-border pb-2'>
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
            <div className='flex items-start justify-between gap-4'>
              <div className='flex min-w-0 flex-col gap-2'>
                <h1 className='text-3xl font-medium'>Project settings</h1>
                <p className='max-w-2xl text-pretty text-sm text-muted-foreground'>
                  {props.tab === 'config' ? (
                    <>
                      Configure preview, features, workspaces, and logo in{' '}
                      <code className='font-mono text-xs'>{configFile}</code>. Project
                      settings are saved to this file.
                    </>
                  ) : (
                    <>
                      Configure the project file, providers, models, defaults, and
                      keyboard shortcuts used by this project, or remove it from Agent
                      Center.
                    </>
                  )}
                </p>
              </div>
              <div className='flex shrink-0 flex-wrap items-start justify-end gap-2'>
                {props.tab === 'config' ? <ProjectConfigHeaderActions /> : null}
                <OpenProjectFolderButton />
              </div>
            </div>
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
                    <span className='relative z-10 capitalize'>{tab.label}</span>
                  </TabsTrigger>
                ))}
              </TabsList>
            </LayoutGroup>
          </MotionConfig>
        </div>
        <TabsContent value='general' className='flex flex-col gap-6'>
          <ProviderSourceSettings />
          {/* Remount when the account source changes so the providers reload. */}
          <AgentModelsPage key={providerSource?.providerRoot} view='ai-providers' />
          <AgentModelsPage
            key={`defaults:${providerSource?.providerRoot}`}
            view='defaults'
          />
        </TabsContent>
        <TabsContent value='config' className='flex flex-col gap-6'>
          <ProjectConfigSettings />
        </TabsContent>
        <TabsContent value='shortcuts'>
          <KeyboardShortcutsSettings />
        </TabsContent>
        <TabsContent value='danger' className='flex flex-col gap-6'>
          <DangerZoneSettings />
        </TabsContent>
      </Tabs>
    </div>
  )
}
