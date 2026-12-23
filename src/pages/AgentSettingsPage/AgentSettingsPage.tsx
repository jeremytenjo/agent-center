import { useEffect } from 'react'
import { ArrowLeftIcon } from 'lucide-react'

import { PageHeader, PageHeaderTabs } from '../../app/shells/PageHeader/PageHeader'
import { Button } from '../../components/ui/button'
import { Tabs, TabsContent } from '../../components/ui/tabs'
import { withAgentCenterParams } from '../../utils/navigation/agentFeatureUrl/agentFeatureUrl'
import { AgentModelsPage } from '../AgentModelsPage/AgentModelsPage'
import { BrowserSettings } from './BrowserSettings/BrowserSettings'
import { DangerZoneSettings } from './DangerZoneSettings/DangerZoneSettings'
import { KeyboardShortcutsSettings } from './KeyboardShortcutsSettings'
import { ProjectConfigSettings } from './ProjectConfigSettings/ProjectConfigSettings'
import { ProjectConfigHeaderActions } from './ProjectConfigSettings/ProjectConfigHeaderActions/ProjectConfigHeaderActions'
import { OpenProjectFolderButton } from './OpenProjectFolderButton/OpenProjectFolderButton'
import {
  ProviderSourceSettings,
  useProviderSource,
} from './ProviderSourceSettings/ProviderSourceSettings'
import { ProjectSetupBanner } from '../../modules/projectSetup/ui/ProjectSetup/ProjectSetupBanner'
import { desktopBridge } from '../../utils/host/host/host'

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
