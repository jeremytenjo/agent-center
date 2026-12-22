import type { BrowserWindow } from 'electron'
import { createHash } from 'node:crypto'
import { realpathSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import type { ProjectStartup } from '../../src/utils/project/projectStartup/projectStartup'
import { appRoute } from '../appWindows/appWindow'
import {
  isGlobalBrowserLayout,
  layoutFile,
  legacyGlobalBrowserLayoutFile,
  readJsonFile,
  readLayoutRequest,
  startupFile,
  workspaceStartupSchema,
  writeStartupFile,
} from './layoutStore'

const SWITCHING = 'Project is switching.'

/** What a project page reads before its first render, and the layouts it saves. */
export function layoutRoutes(props: {
  /** This build's Electron state directory, where layouts live. */
  stateDirectory: string
  /** The user data both builds share, where the startup workspace lives. */
  userData: string
  /** Live app windows notified when an app-wide layout (Global Browser) changes. */
  liveTargets?: () => { window: BrowserWindow }[]
}) {
  const layoutOf = (project: string, request: unknown) =>
    layoutFile({
      stateDirectory: props.stateDirectory,
      project,
      ...readLayoutRequest(request),
    })
  return [
    appRoute({
      channel: 'project:bootstrap',
      mode: 'invoke',
      sender: 'appFrame',
      denied: SWITCHING,
      handle: ({ target }): ProjectStartup => {
        const projectPath = realpathSync(target.project)
        return {
          storageScope: createHash('sha256').update(projectPath).digest('hex'),
          projectPath,
          projectName: path.basename(projectPath),
          sectionsLayout: target.projectsScreen
            ? null
            : readJsonFile(layoutOf(target.project, 'sections')),
          workspace: target.projectsScreen
            ? null
            : (workspaceStartupSchema.safeParse(
                readJsonFile(
                  startupFile({ userData: props.userData, project: target.project }),
                ),
              ).data ?? null),
        }
      },
    }),
    appRoute({
      channel: 'project:startup-save',
      mode: 'invoke',
      sender: 'appFrame',
      args: [z.unknown()],
      // A refused save is dropped: the page saves again on its next change.
      refused: { value: undefined },
      handle: ({ target, args: [snapshot] }) => {
        const parsed = workspaceStartupSchema.safeParse(snapshot)
        if (target.projectsScreen || !parsed.success) return
        writeStartupFile(
          startupFile({ userData: props.userData, project: target.project }),
          parsed.data,
        )
      },
    }),
    appRoute({
      channel: 'layout:load',
      mode: 'invoke',
      sender: 'pageFrame',
      denied: SWITCHING,
      args: [z.unknown()],
      handle: ({ target, args: [request] }) => {
        const parsed = readLayoutRequest(request)
        const stored = readJsonFile(layoutOf(target.project, request))
        if (stored !== null || !isGlobalBrowserLayout(parsed) || !target.projectsScreen) {
          return stored
        }
        return readJsonFile(
          legacyGlobalBrowserLayoutFile({
            stateDirectory: props.stateDirectory,
            project: target.project,
          }),
        )
      },
    }),
    appRoute({
      channel: 'layout:save',
      mode: 'invoke',
      sender: 'pageFrame',
      denied: SWITCHING,
      args: [z.unknown(), z.unknown()],
      handle: ({ target, args: [layout, request] }) => {
        const data = JSON.stringify(layout)
        if (data.length > 1000000) throw new Error('Layout is too large')
        writeFileSync(layoutOf(target.project, request), data)
        const parsed = readLayoutRequest(request)
        if (!isGlobalBrowserLayout(parsed)) return
        props.liveTargets?.().forEach((item) => {
          if (item.window === target.window || item.window.isDestroyed()) return
          item.window.webContents.send('layout:changed', {
            scope: parsed.scope,
            workspaceId: parsed.workspaceId,
            layout,
          })
        })
      },
    }),
  ]
}
