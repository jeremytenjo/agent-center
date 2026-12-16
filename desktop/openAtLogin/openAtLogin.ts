import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

export const OPEN_AT_LOGIN_LABEL = 'com.agent-center.open-at-login'
const MARKER = '<!-- Managed by Agent Center open at login -->'

/** How desktop/start.ts says to start Agent Center again: node and the checkout. */
export type Launcher = { node: string; checkout: string }

export function parseLauncher(props: { value: string | undefined }): {
  launcher: Launcher | null
} {
  try {
    const parsed = JSON.parse(props.value ?? '') as Partial<Launcher>
    if (typeof parsed.node === 'string' && typeof parsed.checkout === 'string')
      return { launcher: { node: parsed.node, checkout: parsed.checkout } }
  } catch {
    /* Not started through desktop/start.ts. */
  }
  return { launcher: null }
}

const escape = (value: string): string =>
  value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

/**
 * A launch agent that runs `npm run desktop` from the checkout at login, with
 * `--hidden` so Agent Center starts in the menu bar without opening a window.
 * It goes through desktop/start.ts so Agent Center runs from its snapshot and
 * can restart into updates, as when started from a terminal.
 */
export function openAtLoginPlist(props: {
  launcher: Launcher
  pathVariable: string
  log: string
}): { plist: string } {
  const args = [
    props.launcher.node,
    path.join(props.launcher.checkout, 'node_modules', 'tsx', 'dist', 'cli.mjs'),
    path.join(props.launcher.checkout, 'desktop', 'start.ts'),
    '--hidden',
  ]
  return {
    plist: `<?xml version="1.0" encoding="UTF-8"?>
${MARKER}
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${OPEN_AT_LOGIN_LABEL}</string>
<key>ProgramArguments</key><array>${args.map((arg) => `<string>${escape(arg)}</string>`).join('')}</array>
<key>WorkingDirectory</key><string>${escape(props.launcher.checkout)}</string>
<key>EnvironmentVariables</key><dict><key>PATH</key><string>${escape(props.pathVariable)}</string></dict>
<key>RunAtLoad</key><true/>
<key>ProcessType</key><string>Interactive</string>
<key>StandardOutPath</key><string>${escape(props.log)}</string>
<key>StandardErrorPath</key><string>${escape(props.log)}</string>
</dict></plist>
`,
  }
}

/**
 * Adds or removes the login item. It is only written, never loaded now:
 * launchd starts it at the next login. A file at the path that Agent Center
 * did not write is left alone.
 */
export function syncOpenAtLogin(props: {
  enabled: boolean
  launcher: Launcher | null
  log: string
  platform?: string
  pathVariable?: string
  launchAgents?: string
}): { supported: boolean; error?: string } {
  if ((props.platform ?? process.platform) !== 'darwin') return { supported: false }
  const directory = props.launchAgents ?? path.join(homedir(), 'Library', 'LaunchAgents')
  const file = path.join(directory, `${OPEN_AT_LOGIN_LABEL}.plist`)
  try {
    const existing = existsSync(file) ? readFileSync(file, 'utf8') : null
    if (existing !== null && !existing.includes(MARKER))
      return { supported: true, error: `Another file is at ${file}.` }
    if (!props.enabled) {
      if (existing !== null) rmSync(file)
      return { supported: true }
    }
    if (!props.launcher)
      return {
        supported: true,
        error: 'Start Agent Center with npm run desktop to open it at login.',
      }
    const { plist } = openAtLoginPlist({
      launcher: props.launcher,
      pathVariable: props.pathVariable ?? process.env.PATH ?? '/usr/bin:/bin',
      log: props.log,
    })
    if (existing === plist) return { supported: true }
    mkdirSync(directory, { recursive: true })
    mkdirSync(path.dirname(props.log), { recursive: true })
    const temporary = `${file}.${process.pid}.tmp`
    writeFileSync(temporary, plist, { mode: 0o644 })
    renameSync(temporary, file)
    return { supported: true }
  } catch (error) {
    return {
      supported: true,
      error: `Could not update the login item: ${error instanceof Error ? error.message : String(error)}`,
    }
  }
}
