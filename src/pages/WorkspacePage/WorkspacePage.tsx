import { useState, type ReactNode } from 'react'
import useSWR from 'swr'
import {
  BotIcon,
  CodeIcon,
  LayoutDashboardIcon,
  ListChecksIcon,
  TerminalIcon,
} from 'lucide-react'

import { AgentSidebar } from '../AgentCenterPage/AgentCenterPage'
import { WorkspaceDock } from './WorkspaceDock'
import { SourceControlPanel } from '../../components/SourceControl/SourceControlPanel'
import { TerminalDock } from '../../components/WorkspaceTerminal/TerminalDock'
import { WorkspaceNpmScripts } from '../../components/WorkspaceNpmScripts/WorkspaceNpmScripts'
import DockableWorkspace from '../../components/DockableWorkspace/DockableWorkspace'
import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { Card, CardContent } from '../../components/ui/card'
import { apiGet, apiPost } from '../../utils/api'

function WorkspaceSectionTab(props: { icon: ReactNode; label: string }) {
  return (
    <div className='flex h-8 shrink-0 items-center border-b border-border bg-background px-2'>
      <span className='inline-flex h-6 items-center gap-1.5 rounded-md bg-muted px-2.5 text-xs font-medium text-foreground'>
        {props.icon}
        {props.label}
      </span>
    </div>
  )
}

type WorkspacesResponse = {
  name: string
  workspaces: { path: string; main: boolean }[]
}

export function WorkspacePage(props: {
  mainAppUrl: string
  onProjects: () => void
  onProject: () => void
  onCreateFeature: () => void
}) {
  const { data } = useSWR<WorkspacesResponse>('/api/project/workspaces', (path: string) =>
    apiGet<WorkspacesResponse>({ path }),
  )
  const { data: projects } = useSWR(
    'desktop:projects',
    async () => (await window.agentCenterDesktop?.listProjects()) ?? { projects: [] },
  )
  const projectFavicon = projects?.projects.find(
    (project) =>
      project.path === data?.workspaces.find((workspace) => workspace.main)?.path,
  )?.favicon
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [savingSettings, setSavingSettings] = useState(false)
  const [settingsError, setSettingsError] = useState('')
  const { data: settings, mutate: mutateSettings } = useSWR<{
    agentWorktrees: boolean
  }>('/api/workspace/settings', (path: string) =>
    apiGet<{ agentWorktrees: boolean }>({ path }),
  )
  const sidebar = (
    <AgentSidebar
      docked
      onCreateFeature={props.onCreateFeature}
      workspace={{
        projectName: data?.name ?? 'Project',
        name: 'Main',
        onProjects: props.onProjects,
        onProject: props.onProject,
        onSettings: () => setSettingsOpen(true),
      }}
    />
  )
  const main = (
    <main className='flex h-full min-h-0 min-w-0 flex-col'>
      {settingsOpen ? (
        <div className='flex flex-col gap-6 p-6'>
          <div>
            <Button variant='ghost' size='sm' onClick={() => setSettingsOpen(false)}>
              Back to workspace
            </Button>
            <h1 className='mt-4 text-3xl font-medium'>Workspace settings</h1>
            <p className='mt-2 text-sm text-muted-foreground'>
              Configure how new agents work in Main.
            </p>
          </div>
          <Card>
            <CardContent className='flex items-start gap-3 p-4'>
              <Checkbox
                id='agent-worktrees'
                checked={settings?.agentWorktrees ?? false}
                disabled={!settings || savingSettings}
                onCheckedChange={(checked) => {
                  setSavingSettings(true)
                  setSettingsError('')
                  void apiPost<{ agentWorktrees: boolean }>({
                    path: '/api/workspace/settings',
                    body: { agentWorktrees: checked === true },
                  })
                    .then((result) => mutateSettings(result, false))
                    .catch((failure) =>
                      setSettingsError(
                        failure instanceof Error ? failure.message : String(failure),
                      ),
                    )
                    .finally(() => setSavingSettings(false))
                }}
              />
              <div>
                <label htmlFor='agent-worktrees' className='text-sm font-medium'>
                  Create a separate worktree for each agent
                </label>
                <p className='mt-1 text-xs text-muted-foreground'>
                  When off, new agents work in the Main checkout. Changes apply to new
                  conversations.
                </p>
              </div>
            </CardContent>
          </Card>
          {settingsError ? (
            <p role='alert' className='text-sm text-destructive'>
              {settingsError}
            </p>
          ) : null}
        </div>
      ) : (
        <WorkspaceDock
          projectName={data?.name ?? 'Project preview'}
          projectUrl={props.mainAppUrl}
          projectFavicon={projectFavicon}
        />
      )}
    </main>
  )
  return (
    <div className='flex h-screen min-h-0 overflow-hidden bg-background text-foreground'>
      <DockableWorkspace
        storageKey='agent-center-workspace-sections-v1'
        className='min-h-0 min-w-0 flex-1'
        rightRailPanelIds={['source-code', 'terminal', 'npm-scripts']}
        panels={[
          {
            id: 'agents',
            title: (
              <span className='inline-flex items-center gap-2'>
                <BotIcon aria-hidden='true' className='size-4' />
                Agents
              </span>
            ),
            label: 'Agents',
            content: (
              <div className='flex h-full min-h-0 flex-col'>
                <WorkspaceSectionTab
                  icon={<BotIcon aria-hidden='true' className='size-3.5' />}
                  label='Agents'
                />
                <div className='min-h-0 flex-1'>{sidebar}</div>
              </div>
            ),
            initialWidth: 360,
          },
          {
            id: 'main',
            title: (
              <span className='inline-flex items-center gap-1.5 text-xs'>
                <LayoutDashboardIcon aria-hidden='true' className='size-3.5' />
                Main
              </span>
            ),
            label: 'Main',
            content: main,
            defaultPosition: { referencePanel: 'agents', direction: 'right' },
          },
          {
            id: 'terminal',
            title: (
              <span className='inline-flex items-center gap-2'>
                <TerminalIcon aria-hidden='true' className='size-4' />
                Terminal
              </span>
            ),
            label: 'Terminal',
            railIcon: <TerminalIcon aria-hidden='true' className='size-4' />,
            content: <TerminalDock />,
            defaultPosition: { referencePanel: 'main', direction: 'within' },
            inactive: true,
          },
          {
            id: 'source-code',
            title: (
              <span className='inline-flex items-center gap-2'>
                <CodeIcon aria-hidden='true' className='size-4' />
                Source Code
              </span>
            ),
            label: 'Source Code',
            railIcon: <CodeIcon aria-hidden='true' className='size-4' />,
            content: (
              <div className='flex h-full min-h-0 flex-col'>
                <WorkspaceSectionTab
                  icon={<CodeIcon aria-hidden='true' className='size-3.5' />}
                  label='Source Code'
                />
                <div className='min-h-0 flex-1'>
                  <SourceControlPanel inline open onOpenChange={() => {}} />
                </div>
              </div>
            ),
            defaultPosition: { referencePanel: 'main', direction: 'within' },
            inactive: true,
          },
          {
            id: 'npm-scripts',
            title: (
              <span className='inline-flex items-center gap-2'>
                <ListChecksIcon aria-hidden='true' className='size-4' />
                NPM Scripts
              </span>
            ),
            label: 'NPM Scripts',
            railIcon: <ListChecksIcon aria-hidden='true' className='size-4' />,
            content: (
              <div className='flex h-full min-h-0 flex-col'>
                <WorkspaceSectionTab
                  icon={<ListChecksIcon aria-hidden='true' className='size-3.5' />}
                  label='NPM Scripts'
                />
                <div className='min-h-0 flex-1'>
                  <WorkspaceNpmScripts />
                </div>
              </div>
            ),
            defaultPosition: { referencePanel: 'main', direction: 'within' },
            inactive: true,
          },
        ]}
      />
    </div>
  )
}
