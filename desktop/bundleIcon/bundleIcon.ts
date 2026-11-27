import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

/** A short fingerprint of the app icon, so a new icon gets a fresh app bundle. */
export function bundleIconHash(props: { iconPath: string }): { hash: string } {
  return {
    hash: createHash('sha256').update(readFileSync(props.iconPath)).digest('hex').slice(0, 8),
  }
}

/**
 * Write a 1024px PNG as the bundle's `.icns`, which macOS shows in the app
 * switcher and Finder. Call it before signing the bundle.
 */
export function writeBundleIcon(props: { iconPath: string; icnsPath: string }): void {
  const work = mkdtempSync(path.join(tmpdir(), 'agent-center-icon-'))
  try {
    const iconset = path.join(work, 'icon.iconset')
    execFileSync('/bin/mkdir', [iconset])
    for (const size of [16, 32, 128, 256, 512]) {
      for (const scale of [1, 2]) {
        const pixels = String(size * scale)
        const name = `icon_${size}x${size}${scale === 2 ? '@2x' : ''}.png`
        execFileSync('/usr/bin/sips', [
          '-z',
          pixels,
          pixels,
          props.iconPath,
          '--out',
          path.join(iconset, name),
        ], { stdio: 'ignore' })
      }
    }
    execFileSync('/usr/bin/iconutil', ['-c', 'icns', iconset, '-o', props.icnsPath])
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}
