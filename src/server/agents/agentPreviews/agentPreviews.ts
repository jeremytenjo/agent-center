import { spawn, type ChildProcess } from 'node:child_process'
import { createServer, type Server } from 'node:net'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { readFile, realpath } from 'node:fs/promises'
import { parseEnv } from 'node:util'

import { readProjectConfig } from '../../../core/repositories/projectConfig/projectConfig'
import type { NextConfigOverlayState } from '../../inspector/nextConfigOverlay/nextConfigOverlay'
import {
  installNextConfigOverlay,
  removeNextConfigOverlay,
} from '../../inspector/nextConfigOverlay/nextConfigOverlay'
import { preparePreviewInspector } from '../../inspector/preparePreviewInspector/preparePreviewInspector'

type Preview = {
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

/** Each key identifies one agent, not a browser tab. */
export function createAgentPreviews() {
  const previews = new Map<string, Preview>()
  const starting = new Map<string, Promise<Preview>>()
  const stopping = new Map<string, Promise<void>>()

  async function start(props: {
    key: string
    root: string
    projectRoot?: string
    label?: string
  }): Promise<Preview> {
    await stopping.get(props.key)
    const current = previews.get(props.key)
    if (
      current &&
      !current.stopped &&
      current.child.exitCode === null &&
      current.child.signalCode === null &&
      !current.error
    )
      return current
    const pending = starting.get(props.key)
    if (pending) return pending
    const operation = (async () => {
      if (current?.reservation) {
        const reservation = current.reservation
        current.reservation = undefined
        await new Promise<void>((resolve) => reservation.close(() => resolve()))
      }
      const port =
        current?.port ??
        (await new Promise<number>((resolve, reject) => {
          const server = createServer()
          server.once('error', reject)
          server.listen(0, '127.0.0.1', () => {
            const address = server.address()
            if (!address || typeof address === 'string') {
              server.close()
              reject(new Error('Could not allocate a preview port.'))
              return
            }
            server.close(() => resolve(address.port))
          })
        }))
      const projectConfig = await readProjectConfig({ root: props.root })
      if (projectConfig.diagnostics.length > 0)
        throw new Error(projectConfig.diagnostics[0]!.message)
      const previewConfig = projectConfig.config.preview
      const manifest: { scripts?: Record<string, string> } = await readFile(
        join(props.root, 'package.json'),
        'utf8',
      )
        .then((value) => JSON.parse(value) as { scripts?: Record<string, string> })
        .catch((error: NodeJS.ErrnoException) => {
          if (error.code === 'ENOENT') return {}
          throw error
        })
      const packageScript = manifest.scripts?.web
        ? 'web'
        : manifest.scripts?.dev
          ? 'dev'
          : undefined
      const script = previewConfig?.npmScript ?? previewConfig?.script ?? packageScript
      if (previewConfig?.command) {
        if (!previewConfig.args)
          throw new Error('Set preview.command and preview.args together.')
      } else if (script) {
        if (!manifest.scripts?.[script])
          throw new Error(
            `Add the ${script} script to package.json or set preview.command in agent-center.config.ts.`,
          )
      } else
        throw new Error(
          'Configure preview in agent-center.config.ts or add a web or dev script to package.json.',
        )
      const command = previewConfig?.command ?? 'npm'
      const args = previewConfig?.command
        ? previewConfig.args!.map((arg) => arg.replaceAll('{port}', String(port)))
        : previewConfig?.npmScript
          ? ['run', script!]
          : ['run', script!, '--', '--port', String(port)]
      const environment = previewConfig?.env
      let fileEnvironment: NodeJS.Dict<string> = {}
      if (previewConfig?.envFile !== undefined) {
        if (isAbsolute(previewConfig.envFile))
          throw new Error('Set preview.envFile to a relative path inside the project.')
        const projectDirectory = await realpath(props.projectRoot ?? props.root)
        const environmentFile = await realpath(
          resolve(projectDirectory, previewConfig.envFile),
        ).catch(() => {
          throw new Error(
            `The preview environment file was not found: ${previewConfig.envFile}.`,
          )
        })
        const relativeFile = relative(projectDirectory, environmentFile)
        if (
          !relativeFile ||
          relativeFile === '..' ||
          relativeFile.startsWith(`..${sep}`) ||
          isAbsolute(relativeFile)
        )
          throw new Error('The environment file must be inside the project.')
        fileEnvironment = parseEnv(await readFile(environmentFile, 'utf8'))
      }
      const inspector = await preparePreviewInspector({
        root: props.root,
        agentCenterUrl: process.env.AGENT_CENTER_URL ?? '',
        script,
        custom: Boolean(previewConfig?.command || previewConfig?.npmScript),
        settingsRoot: props.projectRoot ?? props.root,
      })
      if (inspector.warning) console.warn(`[agent-center] ${inspector.warning}`)
      let nextOverlay: NextConfigOverlayState | undefined
      if (inspector.nextWrapperPath) {
        nextOverlay = installNextConfigOverlay({
          root: props.root,
          wrapperPath: inspector.nextWrapperPath,
        })
      }
      let child: ChildProcess
      try {
        child = spawn(command, inspector.args ? [...args, ...inspector.args] : args, {
          cwd: props.root,
          env: {
            ...process.env,
            CI: '1',
            BROWSER: 'none',
            ...(previewConfig?.npmScript ? { PORT: String(port) } : {}),
            EXPO_PUBLIC_AGENT_CENTER_PREVIEW: '1',
            ...fileEnvironment,
            ...(environment as Record<string, string> | undefined),
            ...inspector.env,
          },
          detached: process.platform !== 'win32',
          stdio: ['ignore', 'pipe', 'pipe'],
        })
      } catch (error) {
        if (nextOverlay) removeNextConfigOverlay(nextOverlay)
        throw error
      }
      const preview: Preview = {
        port,
        child,
        root: props.root,
        projectRoot: props.projectRoot,
        label: props.label ?? current?.label ?? props.key,
        output: '',
        ...(nextOverlay ? { nextOverlay } : {}),
      }
      previews.set(props.key, preview)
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
    })()
    starting.set(props.key, operation)
    try {
      return await operation
    } finally {
      starting.delete(props.key)
    }
  }

  async function pause(props: { key: string }): Promise<void> {
    const preview = previews.get(props.key)
    if (!preview || preview.stopped) return stopping.get(props.key)
    const operation = (async () => {
      preview.stopped = true
      preview.ready = false
      if (
        preview.child.pid &&
        preview.child.exitCode === null &&
        preview.child.signalCode === null
      ) {
        let timeout: ReturnType<typeof setTimeout>
        const exited = new Promise<void>((resolve) => {
          timeout = setTimeout(resolve, 3000)
          preview.child.once('exit', () => {
            clearTimeout(timeout)
            resolve()
          })
        })
        try {
          process.kill(
            process.platform === 'win32' ? preview.child.pid : -preview.child.pid,
            'SIGTERM',
          )
        } catch {
          clearTimeout(timeout!)
          return
        }
        await exited
        if (preview.child.exitCode === null && preview.child.signalCode === null)
          throw new Error('Preview server did not stop.')
      }
      if (preview.nextOverlay) removeNextConfigOverlay(preview.nextOverlay)
      const reservation = createServer()
      await new Promise<void>((resolve, reject) => {
        reservation.once('error', reject)
        reservation.listen(preview.port, '127.0.0.1', () => resolve())
      })
      if (previews.get(props.key) !== preview) {
        reservation.close()
        return
      }
      reservation.unref()
      preview.reservation = reservation
    })()
    stopping.set(props.key, operation)
    try {
      await operation
    } finally {
      stopping.delete(props.key)
    }
  }

  async function resume(props: { key: string }): Promise<void> {
    const preview = previews.get(props.key)
    if (!preview) throw new Error('Preview server no longer exists.')
    await start({
      key: props.key,
      root: preview.root,
      projectRoot: preview.projectRoot,
      label: preview.label,
    })
  }

  function stop(props: { key: string }): void {
    const preview = previews.get(props.key)
    if (!preview) return
    previews.delete(props.key)
    preview.reservation?.close()
    if (preview.nextOverlay) removeNextConfigOverlay(preview.nextOverlay)
    if (
      preview.child.pid &&
      preview.child.exitCode === null &&
      preview.child.signalCode === null
    ) {
      try {
        process.kill(
          process.platform === 'win32' ? preview.child.pid : -preview.child.pid,
          'SIGTERM',
        )
      } catch {
        /* Already exited. */
      }
    }
  }

  async function status(props: { key: string }): Promise<{
    port?: number
    state: 'starting' | 'running' | 'stopped' | 'failed' | 'missing'
    error?: string
  }> {
    const preview = previews.get(props.key)
    if (!preview) return { state: 'missing' }
    if (preview.stopped) return { port: preview.port, state: 'stopped' }
    if (preview.error)
      return { port: preview.port, state: 'failed', error: preview.error }
    if (preview.ready) return { port: preview.port, state: 'running' }
    try {
      await fetch(`http://127.0.0.1:${preview.port}/`, {
        signal: AbortSignal.timeout(1000),
      })
      preview.ready = true
      return { port: preview.port, state: 'running' }
    } catch {
      return { port: preview.port, state: 'starting' }
    }
  }

  async function list(): Promise<{
    previews: { key: string; label: string; port?: number; state: string }[]
  }> {
    return {
      previews: await Promise.all(
        Array.from(previews.entries()).map(async ([key, preview]) => ({
          key,
          label: preview.label,
          ...(await status({ key })),
        })),
      ),
    }
  }

  function close(): void {
    Array.from(previews.keys()).forEach((key) => stop({ key }))
  }
  return { start, status, pause, resume, list, stop, close }
}
