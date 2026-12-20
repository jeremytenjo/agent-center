import { useEffect } from 'react'
import useSWR from 'swr'
import { ArrowLeftIcon } from 'lucide-react'

import { PageHeader, PageHeaderTabs } from '../../components/PageHeader/PageHeader'
import { Button } from '../../components/ui/button'
import { Tabs, TabsContent } from '../../components/ui/tabs'
import type { ProjectConfigView } from '../../schemas/projectConfig.schema'
import { apiGet } from '../../utils/api'
import { withAgentCenterParams } from '../../lib/agentFeatureUrl'
import { AgentModelsPage } from '../AgentModelsPage/AgentModelsPage'
import { BrowserSettings } from './BrowserSettings/BrowserSettings'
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
import { desktopBridge } from '../../lib/host/host'

export type AgentSettingsTab = 'general' | 'browser' | 'config' | 'shortcuts' | 'danger'

const SETTINGS_TABS: { id: AgentSettingsTab; label: string }[] = [
  { id: 'general', label: 'General' },
  { id: 'config', label: 'Project Configuration' },
  { id: 'browser', label: 'Browser' },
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
    <div className='w-full'>
      <PageHeader
        title={<h1>Project settings</h1>}
        actions={
          <>
            {desktopBridge() ? null : (
              <Button variant='outline' size='sm' asChild>
                <a href='#/'>
                  <ArrowLeftIcon data-icon='inline-start' />
                  Project
                </a>
              </Button>
            )}
            {props.tab === 'config' ? <ProjectConfigHeaderActions /> : null}
            <OpenProjectFolderButton />
          </>
        }
      />
      <Tabs
        value={props.tab}
        onValueChange={(value) => {
          if (!SETTINGS_TABS.some((tab) => tab.id === value)) return
          window.location.hash = withAgentCenterParams(
            `#/agent-center/settings/${value as AgentSettingsTab}`,
          )
        }}
        className='gap-0'
      >
        <PageHeaderTabs label='Project settings sections' tabs={SETTINGS_TABS} />
        <div className='mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 sm:px-6'>
          <p className='max-w-2xl text-pretty text-sm text-muted-foreground'>
            {props.tab === 'config' ? (
              <>
                Configure preview, features, workspaces, and logo in{' '}
                <code className='font-mono text-xs'>{configFile}</code>. Project settings
                are saved to this file.
              </>
            ) : props.tab === 'browser' ? (
              <>
                Choose which browser profile this project uses for cookies, logins, and
                site data.
              </>
            ) : (
              <>
                Configure the project file, providers, models, defaults, and keyboard
                shortcuts used by this project, or remove it from Agent Center.
              </>
            )}
          </p>
          {desktopBridge() ? null : <ProjectSetupBanner />}
          <TabsContent value='general' className='flex flex-col gap-6'>
            <ProviderSourceSettings />
            {/* Remount when the account source changes so the providers reload. */}
            <AgentModelsPage key={providerSource?.providerRoot} view='ai-providers' />
            <AgentModelsPage
              key={`defaults:${providerSource?.providerRoot}`}
              view='defaults'
            />
          </TabsContent>
          <TabsContent value='browser' className='flex flex-col gap-6'>
            <BrowserSettings />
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
        </div>
      </Tabs>
    </div>
  )
}
