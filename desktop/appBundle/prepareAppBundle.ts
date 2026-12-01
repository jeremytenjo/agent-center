import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import path from 'node:path'

import { bundleIconHash, writeBundleIcon } from '../bundleIcon/bundleIcon'

const require = createRequire(import.meta.url)

/**
 * The Electron executable `npm run desktop` starts. On macOS it is a copy of
 * Electron's app renamed "Agent Center", with the app's bundle id and icon, and
 * re-signed, cached under node_modules/.cache by identity and icon. Elsewhere it
 * is Electron itself.
 */
export function prepareAppBundle(props: {
  /** The Agent Center checkout whose icon and node_modules cache it uses. */
  home: string
  /** Electron's executable, as `require('electron')` reports it. */
  electron: string
}): { executable: string } {
  if (process.platform !== 'darwin') return { executable: props.electron }
  // The Dock reads its label from the app bundle, not Electron's app.setName().
  const sourceBundle = props.electron.slice(0, props.electron.indexOf('.app/') + 4)
  const iconPath = path.join(props.home, 'public', 'agent-center-app-icon.png')
  // Icon Composer source; compiled into the bundle so macOS 26+ uses the system icon shape.
  const iconComposerPath = path.join(props.home, 'public', 'agent-center-app-icon.icon')
  // macOS uses the bundle ID for notification attribution and icon lookup.
  const bundleId = 'com.github.jeremytenjo.agent-center'
  // Changes to the identity or icon get a new bundle so running processes
  // keep the original signed bundle.
  const cache = path.join(
    props.home,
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
  return { executable: path.join(bundle, 'Contents', 'MacOS', 'Electron') }
}
