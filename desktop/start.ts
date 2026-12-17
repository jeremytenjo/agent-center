import { watchPreviewSources } from './previewSources/previewSources'
import { context } from 'esbuild'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
const require = createRequire(import.meta.url)
const __dirname = path.dirname(fileURLToPath(import.meta.url))
import { spawn } from 'node:child_process'
import path from 'node:path'
import { prepareAppBundle } from './appBundle/prepareAppBundle'
import { buildVariable, type AgentCenterBuild } from './buildIdentity/buildIdentity'
import {
  launchCommand,
  prepareDisclaimedLauncher,
} from './appBundle/disclaimedLauncher/disclaimedLauncher'
import { desktopBuildOptions } from './desktopBuildOptions/desktopBuildOptions'
import {
  buildDesktopRenderer,
  ensureDesktopRenderer,
  defaultUserData,
  hostReloadExitCode,
  hostRestartExitCode,
  resolveHostSnapshot,
  updateHostSnapshot,
} from './hostSnapshot/hostSnapshot'
const electron = require('electron')
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
// Tells the app that exiting with a restart code starts it again.
env.AGENT_CENTER_SUPERVISED = '1'
// How a login item starts Agent Center again (desktop/openAtLogin).
env.AGENT_CENTER_LAUNCHER = JSON.stringify({
  node: process.execPath,
  checkout: path.resolve(__dirname, '..'),
})

// Agent Center owns its Screen Recording and Accessibility grants instead of
// borrowing them from whatever started it (see disclaimedLauncher).
const { launcher } = prepareDisclaimedLauncher({
  cacheDirectory: path.join(
    __dirname,
    '..',
    'node_modules',
    '.cache',
    'agent-center-electron',
  ),
})
/** The app bundle for a build: Agent Center and Agent Center Preview are separate apps. */
const appFor = (build: AgentCenterBuild) =>
  launchCommand({
    launcher,
    executable: prepareAppBundle({ home: path.join(__dirname, '..'), electron, build })
      .executable,
    args: ['.'],
  })
// `--dev` (or the older `--source`) runs Agent Center Preview live from this checkout.
const fromSource = process.argv.includes('--dev') || process.argv.includes('--source')
if (fromSource) env.AGENT_CENTER_SOURCE = '1'
const electronArgs = process.argv
  .slice(2)
  .filter((arg) => arg !== '--source' && arg !== '--dev')

/**
 * Agent Center runs from a host snapshot, a pinned copy of main, and
 * nothing here watches the working checkout, so agent edits cannot restart it.
 * It starts again from the then-current snapshot when it exits asking to
 * restart, which is how it moves to a newly prepared update. `--dev` runs Agent
 * Center Preview from the checkout instead.
 */
async function createFirstSnapshot() {
  console.log(
    'Creating Agent Center from local main. The first start takes a few minutes.',
  )
  const state = await updateHostSnapshot({
    repo: path.resolve(__dirname, '..'),
    userData: defaultUserData(),
  })
  if (!state.current) throw new Error('No Agent Center snapshot was created.')
  return state.current
}

async function runFromSnapshot(): Promise<boolean> {
  if (fromSource) return false
  // The first start creates the snapshot, so Agent Center never falls back to
  // running the checkout as Agent Center Preview.
  const first =
    (await resolveHostSnapshot({ userData: defaultUserData() })) ??
    (await createFirstSnapshot())
  const app = appFor('everyday')
  let running: ReturnType<typeof spawn> | undefined
  process.on('SIGINT', () => running?.kill('SIGTERM'))
  process.on('SIGTERM', () => running?.kill('SIGTERM'))
  for (;;) {
    const snapshot = (await resolveHostSnapshot({ userData: defaultUserData() })) ?? first
    await ensureDesktopRenderer({ path: snapshot.path })
    console.log(`Agent Center is running from snapshot ${snapshot.commit.slice(0, 12)}.`)
    running = spawn(app.command, [...app.args, ...electronArgs], {
      cwd: snapshot.path,
      stdio: 'inherit',
      env: { ...env, AGENT_CENTER_SOURCE: '', [buildVariable]: 'everyday' },
    })
    const code = await new Promise<number | null>((resolve) =>
      running?.once('exit', (exitCode) => resolve(exitCode)),
    )
    if (code !== hostRestartExitCode && code !== hostReloadExitCode) {
      process.exitCode = code ?? 1
      return true
    }
  }
}

if (await runFromSnapshot()) process.exit()
const checkout = path.resolve(__dirname, '..')
const app = appFor('dev')
env[buildVariable] = 'dev'
if (!fromSource) await buildDesktopRenderer({ path: checkout })

let child: ReturnType<typeof spawn> | undefined
let restarting = false
let stopping = false
let restartQueue = Promise.resolve()

const preview = await watchPreviewSources({ root: checkout })
env.AGENT_CENTER_PREVIEW_SOURCES = preview.destination
// The Project Wheel page is loaded from a file, so Preview rebuilds it on change.
const projectWheelBuild = fromSource
  ? spawn(
      process.execPath,
      [
        path.join(checkout, 'node_modules/vite/bin/vite.js'),
        'build',
        '--mode',
        'project-wheel',
        '--watch',
        '--logLevel',
        'warn',
        '--outDir',
        path.join(checkout, 'desktop', '.build', 'project-wheel'),
      ],
      { cwd: preview.destination, stdio: 'inherit', env: process.env },
    )
  : undefined
// The phone gateway serves the phone app from files too.
const phoneAppBuild = fromSource
  ? spawn(
      process.execPath,
      [
        path.join(checkout, 'node_modules/vite/bin/vite.js'),
        'build',
        '--mode',
        'phone',
        '--watch',
        '--logLevel',
        'warn',
        '--outDir',
        path.join(checkout, 'desktop', '.build', 'phone'),
      ],
      { cwd: preview.destination, stdio: 'inherit', env: process.env },
    )
  : undefined
process.on('exit', () => {
  projectWheelBuild?.kill()
  phoneAppBuild?.kill()
})
const watcher = await context({
  ...desktopBuildOptions().options,
  absWorkingDir: preview.destination,
  outdir: path.join(checkout, 'desktop', '.build'),
  plugins: [
    {
      name: 'restart-electron',
      setup(build) {
        build.onEnd((result) => {
          if (result.errors.length || stopping) return
          restartQueue = restartQueue.then(async () => {
            if (stopping) return
            if (child && child.exitCode === null && child.signalCode === null) {
              restarting = true
              const previous = child
              const exited = new Promise<void>((resolve) =>
                previous.once('exit', () => resolve()),
              )
              previous.kill('SIGTERM')
              await exited
              restarting = false
            }
            if (stopping) return
            startChild()
          })
          return restartQueue
        })
      },
    },
  ],
})

/** Starts Electron from this checkout; Reload in the app starts it again the same way. */
function startChild(): void {
  const started = spawn(app.command, [...app.args, ...electronArgs], {
    cwd: checkout,
    stdio: 'inherit',
    env,
  })
  child = started
  started.once('exit', (code) => {
    if (restarting || stopping) return
    // Agent Center Preview restarts in place; a prepared update is for Agent Center.
    if (code === hostReloadExitCode || code === hostRestartExitCode) {
      restartQueue = restartQueue
        .then(async () => {
          if (stopping || child !== started) return
          if (!fromSource) await buildDesktopRenderer({ path: checkout })
          if (!stopping) startChild()
        })
        .catch((error: unknown) => {
          console.error('Could not rebuild the Agent Center renderer.', error)
          stopping = true
          process.exitCode = 1
          void watcher.dispose().then(() => preview.close())
        })
      return
    }
    stopping = true
    process.exitCode = code ?? 1
    void watcher.dispose().then(() => preview.close())
  })
}
process.on('SIGINT', () => child?.kill('SIGTERM'))
process.on('SIGTERM', () => child?.kill('SIGTERM'))
await watcher.watch()
