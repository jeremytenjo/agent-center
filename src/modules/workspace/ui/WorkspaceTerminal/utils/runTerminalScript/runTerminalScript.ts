import type { DockviewApi } from 'dockview-react'
import { forgetTerminalCommand } from '../terminalCommands/terminalCommands'
import { resetPreviewTerminalOutput } from '../../../../lib/previewTerminalOutput/previewTerminalOutput'
import { getTerminalActivitySnapshot } from '../../../../lib/terminalActivity/terminalActivity'
import {
  getNpmScriptRun,
  startNpmScriptRun,
  stopNpmScriptRun,
} from '../../../../lib/npmScriptRuns/npmScriptRuns'
import { idleShellPanel } from '../idleShellPanel/idleShellPanel'

export const PREVIEW_PANEL_ID = 'preview-dev'

export type TerminalParams = {
  command?: string
  script?: string
  defaultTitle?: string
  preview?: boolean
  previewStart?: boolean
}

export type TerminalRun = {
  title: string
  command: string
  script?: string
  background?: boolean
  preview?: boolean
  forceNew?: boolean
  previewStart?: boolean
  replaceScript?: string
}

/** Runs a command in a terminal tab: reuses a running script's tab, and a preview replaces earlier previews. */
export function runTerminalScript(props: {
  api: DockviewApi
  workspaceId: string
  run: TerminalRun
}): void {
  const { run, workspaceId } = props
  if (run.preview) {
    // Replace every earlier preview terminal. The shared 'preview-dev'
    // session is replaced by the server when the new panel connects; any
    // other preview panel is disposed so its dev server frees the port.
    ;[...props.api.panels].forEach((panel) => {
      const params = (panel.params ?? {}) as TerminalParams
      if (
        !params.preview &&
        panel.id !== PREVIEW_PANEL_ID &&
        !(run.script && params.script === run.script) &&
        !(run.replaceScript && params.script === run.replaceScript)
      )
        return
      stopNpmScriptRun(panel.id, workspaceId)
      if (panel.id === PREVIEW_PANEL_ID)
        forgetTerminalCommand({ sessionKey: panel.id, workspaceId })
      else
        window.dispatchEvent(
          new CustomEvent('workspace-terminal-close', { detail: panel.id }),
        )
      panel.api.close()
    })
    forgetTerminalCommand({ sessionKey: PREVIEW_PANEL_ID, workspaceId })
    resetPreviewTerminalOutput({ workspaceId })
  } else if (run.script && !run.forceNew) {
    const existing = getNpmScriptRun(run.script, workspaceId)
    if (existing) {
      const panel = props.api.panels.find((item) => item.id === existing.panelId)
      if (panel) {
        if (run.background) return
        panel.api.setActive()
        window.dispatchEvent(
          new CustomEvent('workspace-show-panel', { detail: 'terminal' }),
        )
        return
      }
      stopNpmScriptRun(existing.panelId, workspaceId)
    }
  }
  const panelId = run.preview ? PREVIEW_PANEL_ID : crypto.randomUUID()
  // The dev command takes the place of an idle shell (usually Terminal 1)
  // instead of opening a second tab next to it.
  const replaced = run.preview
    ? idleShellPanel({
        panels: props.api.panels.map((item) => ({
          id: item.id,
          params: item.params as Record<string, unknown> | undefined,
        })),
        activities: getTerminalActivitySnapshot().filter(
          (activity) => activity.workspaceId === workspaceId,
        ),
      }).panelId
    : null
  const panel = props.api.addPanel({
    id: panelId,
    component: 'terminal',
    title: run.title,
    renderer: 'always',
    ...(replaced
      ? {
          position: {
            referencePanel: replaced,
            direction: 'within' as const,
            // Where the idle shell's tab was.
            index: Math.max(
              0,
              props.api.panels
                .find((item) => item.id === replaced)
                ?.group.panels.findIndex((item) => item.id === replaced) ?? 0,
            ),
          },
        }
      : {}),
    params: {
      command: run.command,
      defaultTitle: run.title,
      ...(run.preview ? { preview: true } : {}),
      ...(run.previewStart ? { previewStart: true } : {}),
      ...(run.script ? { script: run.script } : {}),
    },
  })
  if (replaced) {
    const idle = props.api.panels.find((item) => item.id === replaced)
    if (idle) {
      window.dispatchEvent(
        new CustomEvent('workspace-terminal-close', { detail: idle.id }),
      )
      idle.api.close()
    }
  }
  if (run.script)
    startNpmScriptRun({
      script: run.script,
      panelId,
      workspaceId,
      startedAt: Date.now(),
    })
  if (!run.background) {
    panel.api.setActive()
    window.dispatchEvent(new CustomEvent('workspace-show-panel', { detail: 'terminal' }))
  }
}
