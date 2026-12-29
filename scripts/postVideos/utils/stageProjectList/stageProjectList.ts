import type { ElectronApplication } from '@playwright/test'

import { stageIpcResponses } from '../stageIpcResponses/stageIpcResponses'

export type DemoProject = {
  name: string
  path: string
  pinned?: boolean
  runningCount?: number
  unreadCount?: number
}

/**
 * Makes the Projects page list fictional projects instead of the temporary test
 * project, whose /private/var path means nothing to a reader. Only the list the
 * page reads changes; the app keeps its real project.
 */
export async function stageProjectList(props: {
  app: ElectronApplication
  projects: DemoProject[]
}): Promise<void> {
  await stageIpcResponses({
    app: props.app,
    responses: {
      'project:list': {
        projects: props.projects.map((project) => ({ ...project, available: true })),
      },
    },
  })
}
