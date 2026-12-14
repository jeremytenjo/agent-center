import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

/**
 * A short fingerprint of the app icon sources, so a new icon gets a fresh app
 * bundle. Covers the fallback PNG and every file in the Icon Composer `.icon`.
 */
export function bundleIconHash(props: { iconPath: string; iconComposerPath?: string }): {
  hash: string
} {
  const hash = createHash('sha256').update(readFileSync(props.iconPath))
  if (props.iconComposerPath && existsSync(props.iconComposerPath)) {
    const files = readdirSync(props.iconComposerPath, {
      recursive: true,
      withFileTypes: true,
    })
      .filter((entry) => entry.isFile())
      .map((entry) => path.join(entry.parentPath, entry.name))
      .sort()
    for (const file of files) {
      hash.update(path.relative(props.iconComposerPath, file)).update(readFileSync(file))
    }
  }
  return { hash: hash.digest('hex').slice(0, 8) }
}

/**
 * Install the app icon into a macOS bundle. Call it before signing the bundle.
 *
 * With Xcode's `actool` available, the Icon Composer `.icon` is compiled into
 * `Assets.car` and named by `CFBundleIconName`, so macOS 26+ renders it in the
 * system icon shape (with dark, tinted, and clear variants) instead of placing
 * a legacy icon on a grey plate. Otherwise the 1024px PNG becomes the `.icns`.
 */
export function writeBundleIcon(props: {
  iconPath: string
  icnsPath: string
  iconComposerPath?: string
  plistPath?: string
}): { compiled: boolean } {
  if (props.iconComposerPath && props.plistPath && existsSync(props.iconComposerPath)) {
    try {
      compileIconComposer({
        iconComposerPath: props.iconComposerPath,
        icnsPath: props.icnsPath,
        plistPath: props.plistPath,
      })
      return { compiled: true }
    } catch {
      /* No Xcode or actool failed: fall back to the PNG iconset. */
    }
  }
  writeIcnsFromPng({ iconPath: props.iconPath, icnsPath: props.icnsPath })
  return { compiled: false }
}

function compileIconComposer(props: {
  iconComposerPath: string
  icnsPath: string
  plistPath: string
}): void {
  const name = path.basename(props.iconComposerPath, '.icon')
  const work = mkdtempSync(path.join(tmpdir(), 'agent-center-icon-'))
  try {
    execFileSync(
      '/usr/bin/xcrun',
      [
        'actool',
        props.iconComposerPath,
        '--compile',
        work,
        '--app-icon',
        name,
        '--enable-on-demand-resources',
        'NO',
        '--development-region',
        'en',
        '--target-device',
        'mac',
        '--platform',
        'macosx',
        '--minimum-deployment-target',
        '11.0',
        '--output-partial-info-plist',
        path.join(work, 'partial.plist'),
      ],
      { stdio: 'ignore' },
    )
    const resources = path.dirname(props.icnsPath)
    // Older macOS reads the `.icns`; macOS 26+ reads the named icon in Assets.car.
    copyFileSync(path.join(work, `${name}.icns`), props.icnsPath)
    copyFileSync(path.join(work, 'Assets.car'), path.join(resources, 'Assets.car'))
    setPlistString({
      plistPath: props.plistPath,
      key: 'CFBundleIconFile',
      value: path.basename(props.icnsPath, '.icns'),
    })
    setPlistString({ plistPath: props.plistPath, key: 'CFBundleIconName', value: name })
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

function setPlistString(props: { plistPath: string; key: string; value: string }): void {
  try {
    execFileSync(
      '/usr/libexec/PlistBuddy',
      ['-c', `Set :${props.key} ${props.value}`, props.plistPath],
      { stdio: 'ignore' },
    )
  } catch {
    execFileSync('/usr/libexec/PlistBuddy', [
      '-c',
      `Add :${props.key} string ${props.value}`,
      props.plistPath,
    ])
  }
}

function writeIcnsFromPng(props: { iconPath: string; icnsPath: string }): void {
  const work = mkdtempSync(path.join(tmpdir(), 'agent-center-icon-'))
  try {
    const iconset = path.join(work, 'icon.iconset')
    execFileSync('/bin/mkdir', [iconset])
    for (const size of [16, 32, 128, 256, 512]) {
      for (const scale of [1, 2]) {
        const pixels = String(size * scale)
        const name = `icon_${size}x${size}${scale === 2 ? '@2x' : ''}.png`
        execFileSync(
          '/usr/bin/sips',
          ['-z', pixels, pixels, props.iconPath, '--out', path.join(iconset, name)],
          { stdio: 'ignore' },
        )
      }
    }
    execFileSync('/usr/bin/iconutil', ['-c', 'icns', iconset, '-o', props.icnsPath])
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}
