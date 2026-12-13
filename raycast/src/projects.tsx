import {
  Action,
  ActionPanel,
  closeMainWindow,
  Icon,
  showHUD,
  List,
  showToast,
  Toast,
} from '@raycast/api'
import { useEffect, useState } from 'react'
import { buildName, listProjects, openAgentCenter } from './agentCenter'

export default function Command() {
  const [projects, setProjects] = useState<ReturnType<typeof listProjects>['projects']>(
    [],
  )
  useEffect(() => {
    setProjects(listProjects().projects)
  }, [])
  return (
    <List searchBarPlaceholder='Search Agent Center projects'>
      <List.EmptyView
        title='No projects found'
        description='Add a project in Agent Center first.'
      />
      {projects.map((project) => (
        <List.Item
          key={project.path}
          title={project.name}
          subtitle={project.path}
          icon={Icon.Folder}
          accessories={project.available ? [] : [{ text: 'Unavailable' }]}
          actions={
            <ActionPanel>
              {(['everyday', 'dev'] as const).map((build) => (
                <Action
                  key={build}
                  title={`Open in ${buildName[build]}`}
                  icon={build === 'dev' ? 'icon-dev.png' : 'icon.png'}
                  onAction={async () => {
                    try {
                      if (!project.available)
                        throw new Error('The project folder is unavailable.')
                      const { fast } = await openAgentCenter({
                        build,
                        project: project.path,
                      })
                      await closeMainWindow()
                      if (!fast)
                        await showHUD(`Opening ${project.name} in ${buildName[build]}…`)
                    } catch (error) {
                      await showToast({
                        style: Toast.Style.Failure,
                        title: `Could not open project in ${buildName[build]}`,
                        message: error instanceof Error ? error.message : String(error),
                      })
                    }
                  }}
                />
              ))}
            </ActionPanel>
          }
        />
      ))}
    </List>
  )
}
