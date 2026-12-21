import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import path from 'node:path'

import { bundleIconHash, writeBundleIcon } from '../bundleIcon/bundleIcon'
import { buildIdentity, type AgentCenterBuild } from '../buildIdentity/buildIdentity'
import { resolveSigningIdentity } from './signingIdentity/signingIdentity'

const require = createRequire(import.meta.url)

/**
 * The Electron executable `npm run desktop` starts. On macOS it is a copy of
 * Electron's app renamed for the build ("Agent Center" or "Agent Center Preview"),
 * with that build's bundle id and icon, and re-signed (with a certificate when
 * one is available, see signingIdentity), cached under node_modules/.cache by
 * identity, icon and signer. Separate bundle ids let macOS show
 * the builds as separate apps. Elsewhere it is Electron itself.
 */
export function prepareAppBundle(props: {
  /** The Agent Center checkout whose icon and node_modules cache it uses. */
  home: string
  /** Electron's executable, as `require('electron')` reports it. */
  electron: string
  /** Which build the bundle is for; Agent Center when omitted. */
  build?: AgentCenterBuild
}): { executable: string } {
  if (process.platform !== 'darwin') return { executable: props.electron }
  // The Dock reads its label from the app bundle, not Electron's app.setName().
  const sourceBundle = props.electron.slice(0, props.electron.indexOf('.app/') + 4)
  // The Icon Composer source is compiled into the bundle so macOS 26+ uses the
  // system icon shape; macOS uses the bundle ID for notification attribution and
  // icon lookup.
  const { appName, bundleId, iconPath, iconComposerPath } = buildIdentity({
    build: props.build ?? 'everyday',
    home: props.home,
  })
  const signer = resolveSigningIdentity()
  // Changes to the identity, icon or signer get a new bundle so running
  // processes keep the original signed bundle.
  const signerKey =
    signer.identity === '-' ? '' : `-signed-${signer.identity.slice(0, 8)}`
  const cache = path.join(
    props.home,
    'node_modules',
    '.cache',
    'agent-center-electron',
    `${require('electron/package.json').version}-${bundleId}-${bundleIconHash({ iconPath, iconComposerPath }).hash}${signerKey}`,
  )
  const bundle = path.join(cache, appName + '.app')
  if (!existsSync(bundle)) {
    mkdirSync(cache, { recursive: true })
    try {
      cpSync(sourceBundle, bundle, { recursive: true, verbatimSymlinks: true })
      const plist = path.join(bundle, 'Contents', 'Info.plist')
      execFileSync('/usr/libexec/PlistBuddy', [
        '-c',
        `Set :CFBundleName ${appName}`,
        plist,
      ])
      execFileSync('/usr/libexec/PlistBuddy', [
        '-c',
        `Set :CFBundleDisplayName ${appName}`,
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
      if (signer.name) console.log(`Signing ${appName} with "${signer.name}".`)
      execFileSync(
        '/usr/bin/codesign',
        ['--force', '--deep', '--sign', signer.identity, bundle],
        { stdio: 'inherit' },
      )
    } catch (error) {
      rmSync(bundle, { recursive: true, force: true })
      throw error
    }
  }
  return { executable: path.join(bundle, 'Contents', 'MacOS', 'Electron') }
}
