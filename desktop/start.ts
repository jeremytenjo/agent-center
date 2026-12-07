import { context } from 'esbuild'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
const require = createRequire(import.meta.url)
const __dirname = path.dirname(fileURLToPath(import.meta.url))
import { spawn } from 'node:child_process'
import path from 'node:path'
import { prepareAppBundle } from './appBundle/prepareAppBundle'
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
} from './hostSnapshot/hostSnapshot'
const electron = require('electron')
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
// Tells the app that exiting with a restart code starts it again.
env.AGENT_CENTER_SUPERVISED = '1'

const { executable } = prepareAppBundle({ home: path.join(__dirname, '..'), electron })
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
const app = launchCommand({ launcher, executable, args: ['.'] })
const fromSource = process.argv.includes('--source')
if (fromSource) env.AGENT_CENTER_SOURCE = '1'
const electronArgs = process.argv.slice(2).filter((arg) => arg !== '--source')

/**
 * With a host snapshot, the app runs from that pinned copy of main and nothing
 * here watches the working checkout, so agent edits cannot restart it. It
 * starts again from the then-current snapshot when it exits asking to restart.
 * `--source` keeps the live-from-source mode for working on Agent Center by hand.
 */
async function runFromSnapshot(
  options: { afterUpdate?: boolean } = {},
): Promise<boolean> {
  if (fromSource && !options.afterUpdate) return false
  const first = await resolveHostSnapshot({ userData: defaultUserData() })
  if (!first) return false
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
      env: { ...env, AGENT_CENTER_SOURCE: '' },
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
if (!fromSource) await buildDesktopRenderer({ path: checkout })

let child: ReturnType<typeof spawn> | undefined
let restarting = false
let stopping = false
let restartQueue = Promise.resolve()

const watcher = await context({
  ...desktopBuildOptions().options,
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
    if (code === hostReloadExitCode) {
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
          void watcher.dispose()
        })
      return
    }
    stopping = true
    // The app was updated to a snapshot: leave source mode and run from it.
    if (code === hostRestartExitCode) {
      void watcher
        .dispose()
        .then(() => runFromSnapshot({ afterUpdate: true }))
        .then((ran) => {
          if (!ran) process.exitCode = 1
          process.exit()
        })
      return
    }
    process.exitCode = code ?? 1
    void watcher.dispose()
  })
}
process.on('SIGINT', () => child?.kill('SIGTERM'))
process.on('SIGTERM', () => child?.kill('SIGTERM'))
await watcher.watch()
