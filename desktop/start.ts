import { context } from 'esbuild'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
const require = createRequire(import.meta.url)
const __dirname = path.dirname(fileURLToPath(import.meta.url))
import { spawn, execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import { bundleIconHash, writeBundleIcon } from './bundleIcon/bundleIcon'
import {
  defaultUserData,
  hostRestartExitCode,
  resolveHostSnapshot,
} from './hostSnapshot/hostSnapshot'
const electron = require('electron')
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE

let executable: string = electron
if (process.platform === 'darwin') {
  // The Dock reads its label from the app bundle, not Electron's app.setName().
  const sourceBundle = electron.slice(0, electron.indexOf('.app/') + 4)
  const iconPath = path.join(__dirname, '..', 'public', 'agent-center-app-icon.png')
  // Icon Composer source; compiled into the bundle so macOS 26+ uses the system icon shape.
  const iconComposerPath = path.join(__dirname, '..', 'public', 'agent-center-app-icon.icon')
  // macOS uses the bundle ID for notification attribution and icon lookup.
  const bundleId = 'com.github.jeremytenjo.agent-center'
  // Changes to the identity or icon get a new bundle so running processes
  // keep the original signed bundle.
  const cache = path.join(
    __dirname,
    '..',
    'node_modules',
    '.cache',
    'agent-center-electron',
    `${require('electron/package.json').version}-${bundleId}-${bundleIconHash({ iconPath, iconComposerPath }).hash}`,
  )
  const bundle = path.join(cache, 'Agent Center.app')
  if (!existsSync(bundle)) {
    mkdirSync(cache, { recursive: true })
    try {
      cpSync(sourceBundle, bundle, { recursive: true, verbatimSymlinks: true })
      const plist = path.join(bundle, 'Contents', 'Info.plist')
      execFileSync('/usr/libexec/PlistBuddy', [
        '-c',
        'Set :CFBundleName Agent Center',
        plist,
      ])
      execFileSync('/usr/libexec/PlistBuddy', [
        '-c',
        'Set :CFBundleDisplayName Agent Center',
        plist,
      ])
      execFileSync('/usr/libexec/PlistBuddy', [
        '-c',
        `Set :CFBundleIdentifier ${bundleId}`,
        plist,
      ])
      const frameworks = path.join(bundle, 'Contents', 'Frameworks')
      readdirSync(frameworks)
        .filter((entry) => entry.endsWith('.app'))
        .forEach((entry) => {
          execFileSync('/usr/libexec/PlistBuddy', [
            '-c',
            `Set :CFBundleIdentifier ${bundleId}.helper`,
            path.join(frameworks, entry, 'Contents', 'Info.plist'),
          ])
        })
      writeBundleIcon({
        iconPath,
        iconComposerPath,
        plistPath: plist,
        icnsPath: path.join(bundle, 'Contents', 'Resources', 'electron.icns'),
      })
      execFileSync('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', bundle], {
        stdio: 'inherit',
      })
    } catch (error) {
      rmSync(bundle, { recursive: true, force: true })
      throw error
    }
  }
  executable = path.join(bundle, 'Contents', 'MacOS', 'Electron')
}
const fromSource = process.argv.includes('--source')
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
    console.log(`Agent Center is running from snapshot ${snapshot.commit.slice(0, 12)}.`)
    running = spawn(executable, ['.', ...electronArgs], {
      cwd: snapshot.path,
      stdio: 'inherit',
      env,
    })
    const code = await new Promise<number | null>((resolve) =>
      running?.once('exit', (exitCode) => resolve(exitCode)),
    )
    if (code !== hostRestartExitCode) {
      process.exitCode = code ?? 1
      return true
    }
  }
}

if (await runFromSnapshot()) process.exit()

let child: ReturnType<typeof spawn> | undefined
let restarting = false
let stopping = false
let restartQueue = Promise.resolve()

const watcher = await context({
  entryPoints: {
    main: 'desktop/main.ts',
    preload: 'desktop/preload.ts',
    notificationWorker: 'desktop/notifications/notificationWorker.ts',
    browserMcp: 'src/mcp/browserServer.ts',
  },
  outdir: 'desktop/.build',
  outExtension: { '.js': '.cjs' },
  bundle: true,
  platform: 'node',
  format: 'cjs',
  external: ['electron', 'esbuild'],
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
            child = spawn(executable, ['.', ...electronArgs], {
              cwd: path.resolve(__dirname, '..'),
              stdio: 'inherit',
              env,
            })
            child.once('exit', (code) => {
              if (restarting || stopping) return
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
          })
          return restartQueue
        })
      },
    },
  ],
})
process.on('SIGINT', () => child?.kill('SIGTERM'))
process.on('SIGTERM', () => child?.kill('SIGTERM'))
await watcher.watch()
