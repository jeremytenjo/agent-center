import { spawn, type ChildProcess } from 'node:child_process'
import type { Server } from 'node:net'

import type { NextConfigOverlayState } from '../../../../inspector/nextConfigOverlay/nextConfigOverlay'
import {
  installNextConfigOverlay,
  removeNextConfigOverlay,
} from '../../../../inspector/nextConfigOverlay/nextConfigOverlay'
import { preparePreviewInspector } from '../../../../inspector/preparePreviewInspector/preparePreviewInspector'
import type { PreviewLaunch } from '../previewLaunch/previewLaunch'

export type Preview = {
  port: number
  child: ChildProcess
  root: string
  projectRoot?: string
  label: string
  reservation?: Server
  stopped?: boolean
  error?: string
  output: string
  ready?: boolean
  nextOverlay?: NextConfigOverlayState
}

/**
 * Starts a preview server with the inspector attached, keeping the tail of
 * its output and recording why it stopped unless it was stopped on purpose.
 */
export async function spawnPreview(props: {
  launch: PreviewLaunch
  port: number
  root: string
  projectRoot?: string
  label: string
}): Promise<Preview> {
  const { launch, port } = props
  const { previewConfig, script } = launch
  const inspector = await preparePreviewInspector({
    root: props.root,
    agentCenterUrl: process.env.AGENT_CENTER_URL ?? '',
    script,
    custom: Boolean(previewConfig?.command || previewConfig?.npmScript),
    settingsRoot: props.projectRoot ?? props.root,
  })
  if (inspector.warning) console.warn(`[agent-center] ${inspector.warning}`)
  const nextOverlay = inspector.nextWrapperPath
    ? installNextConfigOverlay({
        root: props.root,
        wrapperPath: inspector.nextWrapperPath,
      })
    : undefined
  let child: ChildProcess
  try {
    child = spawn(
      launch.command,
      inspector.args ? [...launch.args, ...inspector.args] : launch.args,
      {
        cwd: props.root,
        env: {
          ...process.env,
          CI: '1',
          BROWSER: 'none',
          ...(previewConfig?.npmScript ? { PORT: String(port) } : {}),
          EXPO_PUBLIC_AGENT_CENTER_PREVIEW: '1',
          ...launch.environment,
          ...inspector.env,
        },
        detached: process.platform !== 'win32',
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    )
  } catch (error) {
    if (nextOverlay) removeNextConfigOverlay(nextOverlay)
    throw error
  }
  const preview: Preview = {
    port,
    child,
    root: props.root,
    projectRoot: props.projectRoot,
    label: props.label,
    output: '',
    ...(nextOverlay ? { nextOverlay } : {}),
  }
  const capture = (chunk: Buffer): void => {
    preview.output = (preview.output + chunk.toString()).slice(-4000)
  }
  child.stdout?.on('data', capture)
  child.stderr?.on('data', capture)
  child.on('error', (error) => {
    if (preview.nextOverlay) removeNextConfigOverlay(preview.nextOverlay)
    if (!preview.stopped) preview.error = error.message
  })
  child.on('exit', (code, signal) => {
    if (preview.nextOverlay) removeNextConfigOverlay(preview.nextOverlay)
    if (!preview.stopped)
      preview.error = `Preview exited (${signal ?? code}). ${preview.output}`.trim()
  })
  return preview
}

export function previewRunning(preview: Preview): boolean {
  return Boolean(
    preview.child.pid &&
    preview.child.exitCode === null &&
    preview.child.signalCode === null,
  )
}

/** Sends SIGTERM to the preview's process group; false when it had already exited. */
export function signalPreview(preview: Preview): boolean {
  try {
    process.kill(
      process.platform === 'win32' ? preview.child.pid! : -preview.child.pid!,
      'SIGTERM',
    )
    return true
  } catch {
    return false
  }
}

/**
 * Stops the preview's process group and waits up to 3 seconds for it to
 * exit. False when the process could not be signalled because it was gone.
 */
export async function terminatePreview(preview: Preview): Promise<boolean> {
  if (!previewRunning(preview)) return true
  let timeout: ReturnType<typeof setTimeout> | undefined
  const exited = new Promise<void>((resolve) => {
    timeout = setTimeout(resolve, 3000)
    preview.child.once('exit', () => {
      clearTimeout(timeout)
      resolve()
    })
  })
  if (!signalPreview(preview)) {
    clearTimeout(timeout)
    return false
  }
  await exited
  if (preview.child.exitCode === null && preview.child.signalCode === null)
    throw new Error('Preview server did not stop.')
  return true
}
