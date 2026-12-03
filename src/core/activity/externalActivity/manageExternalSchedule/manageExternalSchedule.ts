import { execFile } from 'node:child_process'
import { mkdir, readFile, realpath, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { activityKey } from '../../projectActivity/projectActivity'
import { resolveUserDataDirectory } from '../../../storage/resolveUserDataDirectory/resolveUserDataDirectory'

const launchctl = promisify(execFile)

export async function manageExternalSchedule(props: {
  action: 'install' | 'remove' | 'status'
  confirm: boolean
  command: string
}) {
  if (process.platform !== 'darwin' || !process.getuid)
    return { supported: false, installed: false }
  const { userDataDirectory } = resolveUserDataDirectory({})
  const name = `com.agent-center.external-activity.${activityKey({ parts: [userDataDirectory] }).slice(0, 12)}`
  const domain = `gui/${process.getuid()}`
  const directory = join(homedir(), 'Library', 'LaunchAgents')
  const file = join(directory, `${name}.plist`)
  const command = (args: string[]) =>
    launchctl('/bin/launchctl', args, { timeout: 3000, maxBuffer: 16_384 })
  const installed = await command(['print', `${domain}/${name}`]).then(
    () => true,
    () => false,
  )
  if (props.action === 'status') return { supported: true, installed, file }
  if (!props.confirm)
    throw new Error(
      'Pass --confirm-schedule to change the machine’s background collection schedule.',
    )
  const existing = await readFile(file, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error
  })
  if (
    existing &&
    (!existing.includes('<!-- Managed by Agent Center external activity -->') ||
      (await realpath(file)) !== file)
  ) {
    throw new Error(
      `The launch agent path is occupied by another configuration. Inspect ${file}.`,
    )
  }
  if (props.action === 'remove') {
    if (installed) await command(['bootout', `${domain}/${name}`])
    if (existing) await unlink(file)
    return { supported: true, installed: false, file }
  }
  const escape = (value: string) =>
    value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  const launch = `${props.command} >/dev/null`
  const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!-- Managed by Agent Center external activity -->
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${name}</string>
<key>ProgramArguments</key><array><string>/bin/sh</string><string>-c</string><string>${escape(launch)}</string></array>
<key>RunAtLoad</key><true/>
<key>StartInterval</key><integer>120</integer>
<key>ProcessType</key><string>Background</string>
</dict></plist>
`
  if (installed && existing === plist) return { supported: true, installed, file }
  if (installed || (existing && existing !== plist))
    throw new Error(
      'Remove the existing schedule before installing it from this CLI or profile.',
    )
  await mkdir(directory, { recursive: true, mode: 0o700 })
  if (!existing) await writeFile(file, plist, { flag: 'wx', mode: 0o600 })
  try {
    await command(['bootstrap', domain, file])
  } catch {
    throw new Error(
      `Could not load ${file}. Run schedule install from a signed-in desktop session or use schedule remove to remove the file.`,
    )
  }
  return { supported: true, installed: true, file }
}
