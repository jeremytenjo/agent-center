import { type BrowserWindow, ipcMain, session } from 'electron'

import {
  createBrowserProfile,
  deleteBrowserProfile,
  readBrowserProfilesSnapshot,
  selectProjectBrowserProfile,
} from '../browserProfiles'

export type BrowserProfileWindowTarget = {
  project: string
  window: BrowserWindow
}

export function registerBrowserProfileIpc<
  TTarget extends BrowserProfileWindowTarget,
>(props: {
  userData: string
  targetOf: (event: Electron.IpcMainInvokeEvent) => TTarget | undefined
  liveTargets: () => TTarget[]
  closeViews: (target: TTarget) => void
}): { registered: true } {
  const notifyAll = (): void => {
    props.liveTargets().forEach((item) => {
      if (item.window.isDestroyed()) return
      const { snapshot } = readBrowserProfilesSnapshot({
        userData: props.userData,
        project: item.project,
      })
      item.window.webContents.send('browser-profiles:changed', snapshot)
    })
  }

  const resetProjectViews = (project: string): void => {
    props.liveTargets().forEach((item) => {
      if (item.project === project) props.closeViews(item)
    })
  }

  ipcMain.handle('browser-profiles:load', (event) => {
    const target = props.targetOf(event)
    if (!target) throw new Error('Project is switching.')
    return readBrowserProfilesSnapshot({
      userData: props.userData,
      project: target.project,
    }).snapshot
  })

  ipcMain.handle('browser-profiles:select', (event, input: unknown) => {
    const target = props.targetOf(event)
    if (!target) throw new Error('Project is switching.')
    const profileId =
      input && typeof input === 'object'
        ? (input as { profileId?: unknown }).profileId
        : undefined
    if (typeof profileId !== 'string' || !profileId.trim()) {
      throw new Error('Invalid browser profile.')
    }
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
  })

  ipcMain.handle('browser-profiles:create', (event, input: unknown) => {
    const target = props.targetOf(event)
    if (!target) throw new Error('Project is switching.')
    const record =
      input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
    if (typeof record.name !== 'string') {
      throw new Error('Enter a profile name.')
    }
    const select = record.select === undefined ? true : Boolean(record.select)
    const { profile, snapshot, changed } = createBrowserProfile({
      userData: props.userData,
      project: target.project,
      name: record.name,
      select,
    })
    if (changed) resetProjectViews(target.project)
    notifyAll()
    return { profile, snapshot }
  })

  ipcMain.handle('browser-profiles:delete', (event, input: unknown) => {
    const target = props.targetOf(event)
    if (!target) throw new Error('Project is switching.')
    const profileId =
      input && typeof input === 'object'
        ? (input as { profileId?: unknown }).profileId
        : undefined
    if (typeof profileId !== 'string' || !profileId.trim()) {
      throw new Error('Invalid browser profile.')
    }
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
  })

  return { registered: true }
}
