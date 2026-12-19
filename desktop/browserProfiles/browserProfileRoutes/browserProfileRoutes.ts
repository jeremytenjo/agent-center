import { type BrowserWindow, session } from 'electron'
import { z } from 'zod'

import { ipcRouteFor } from '../../ipcRoutes/ipcRoute'
import {
  createBrowserProfile,
  deleteBrowserProfile,
  readBrowserProfilesSnapshot,
  selectProjectBrowserProfile,
} from '../browserProfiles'

export type BrowserProfileWindowTarget = {
  project: string
  projectsScreen?: boolean
  window: BrowserWindow
}

const SWITCHING = 'Project is switching.'
const INVALID_PROFILE = 'Invalid browser profile.'
const profileRequest = z.object({
  profileId: z.string().refine((value) => value.trim().length > 0),
})

/** The Browser panel's profiles: which signed-in session a project's previews use. */
export function browserProfileRoutes<TTarget extends BrowserProfileWindowTarget>(props: {
  userData: string
  liveTargets: () => TTarget[]
  closeViews: (target: TTarget) => void
}) {
  const route = ipcRouteFor<BrowserProfileWindowTarget>()
  const profileProject = (item: BrowserProfileWindowTarget): string =>
    item.projectsScreen ? '' : item.project

  const notifyAll = (): void => {
    props.liveTargets().forEach((item) => {
      if (item.window.isDestroyed()) return
      const { snapshot } = readBrowserProfilesSnapshot({
        userData: props.userData,
        project: profileProject(item),
      })
      item.window.webContents.send('browser-profiles:changed', snapshot)
    })
  }

  const resetProjectViews = (project: string): void => {
    props.liveTargets().forEach((item) => {
      if (!item.projectsScreen && item.project === project) props.closeViews(item)
    })
  }

  return [
    route({
      channel: 'browser-profiles:load',
      mode: 'invoke',
      sender: 'appFrame',
      denied: SWITCHING,
      handle: ({ target }) =>
        readBrowserProfilesSnapshot({
          userData: props.userData,
          project: profileProject(target),
        }).snapshot,
    }),
    route({
      channel: 'browser-profiles:select',
      mode: 'invoke',
      sender: 'appFrame',
      denied: SWITCHING,
      invalid: INVALID_PROFILE,
      args: [profileRequest],
      handle: ({ target, args: [{ profileId }] }) => {
        const { snapshot, changed } = selectProjectBrowserProfile({
          userData: props.userData,
          project: target.project,
          profileId,
        })
        if (changed) {
          resetProjectViews(target.project)
          notifyAll()
        }
        return snapshot
      },
    }),
    route({
      channel: 'browser-profiles:create',
      mode: 'invoke',
      sender: 'appFrame',
      denied: SWITCHING,
      invalid: 'Enter a profile name.',
      args: [z.object({ name: z.string(), select: z.unknown().optional() })],
      handle: ({ target, args: [request] }) => {
        const select = request.select === undefined ? true : Boolean(request.select)
        const { profile, snapshot, changed } = createBrowserProfile({
          userData: props.userData,
          project: target.project,
          name: request.name,
          select,
        })
        if (changed) resetProjectViews(target.project)
        notifyAll()
        return { profile, snapshot }
      },
    }),
    route({
      channel: 'browser-profiles:delete',
      mode: 'invoke',
      sender: 'appFrame',
      denied: SWITCHING,
      invalid: INVALID_PROFILE,
      args: [profileRequest],
      handle: ({ target, args: [{ profileId }] }) => {
        const { snapshot, partition, affectedProjects } = deleteBrowserProfile({
          userData: props.userData,
          project: target.project,
          profileId,
        })
        affectedProjects.forEach((project) => resetProjectViews(project))
        void session
          .fromPartition(partition)
          .clearStorageData()
          .catch(() => undefined)
        notifyAll()
        return snapshot
      },
    }),
  ]
}
