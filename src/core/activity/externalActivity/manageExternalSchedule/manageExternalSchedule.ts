import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { mkdir, open, rename, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'
import { activityKey } from '../../projectActivity/projectActivity'
import { resolveUserDataDirectory } from '../../../storage/resolveUserDataDirectory/resolveUserDataDirectory'

const launchctl = promisify(execFile)
const marker = '<!-- Managed by Agent Center external activity -->'

export async function manageExternalSchedule(props: {
  action: 'install' | 'repair' | 'remove' | 'status'
  confirm: boolean
  command?: string
}) {
  if (process.platform !== 'darwin' || !process.getuid)
    return { supported: false, installed: false }
  const { userDataDirectory } = resolveUserDataDirectory({})
  const { readJob, readExisting, plist, file, directory, service, stopJob, startJob } =
    createLaunchAgent({
      userDataDirectory,
      launchCommand: props.command,
      uid: process.getuid(),
    })

  if (props.action === 'status') {
    const [job, existing] = await Promise.all([readJob(), readExisting()])
    const stale = Boolean(props.command && existing !== undefined && existing !== plist)
    const exit = /^\s*last exit code = (-?\d+)/m.exec(job?.stdout ?? '')?.[1]
    const lastExitCode = exit === undefined ? undefined : Number(exit)
    const diagnostic =
      stale || (existing !== undefined && !job)
        ? 'Run ac activity external schedule repair --confirm-schedule from the intended profile and CLI.'
        : lastExitCode
          ? 'The last scheduled process failed. Run ac activity external poll --json and check the configured Node and CLI paths.'
          : undefined
    return {
      supported: true,
      installed: Boolean(job),
      file,
      stale,
      lastExitCode,
      diagnostic,
    }
  }
  if (!props.command) throw new Error('A background collection command is required.')
  if (!props.confirm)
    throw new Error(
      'Pass --confirm-schedule to change the machine’s background collection schedule.',
    )

  await mkdir(directory, { recursive: true, mode: 0o700 })
  const lockFile = `${file}.agent-center.lock`
  const lock = await open(lockFile, 'wx', 0o600).catch(() => {
    throw new Error(
      `Schedule edit is locked at ${lockFile}. Retry after the other edit finishes.`,
    )
  })
  const write = async (content: string) => {
    const temp = `${file}.${randomUUID()}.tmp`
    try {
      await writeFile(temp, content, { flag: 'wx', mode: 0o600 })
      await rename(temp, file)
    } finally {
      await unlink(temp).catch(() => undefined)
    }
  }
  try {
    const [job, existing] = await Promise.all([readJob(), readExisting()])
    if (job && existing === undefined)
      throw new Error(
        `The launchd label is loaded without its managed file. Inspect ${service}.`,
      )
    if (props.action === 'remove') {
      if (job) await stopJob()
      if (existing !== undefined) await unlink(file)
      return { supported: true, installed: false, file }
    }
    if (job && existing === plist) return { supported: true, installed: true, file }
    if (existing !== undefined && existing !== plist && props.action === 'install')
      throw new Error(
        'Run schedule repair --confirm-schedule to replace the stale launch command.',
      )

    if (job) await stopJob()
    try {
      if (existing !== plist) await write(plist)
      await startJob({ recentlyStopped: Boolean(job) })
    } catch (error) {
      const restored = await (async () => {
        if (existing === undefined) await unlink(file).catch(() => undefined)
        else if (existing !== plist) await write(existing)
        if (job) await startJob({ recentlyStopped: Boolean(job) })
        return true
      })().catch(() => false)
      const reason = String((error as NodeJS.ErrnoException).message)
        .trim()
        .slice(0, 512)
      throw new Error(
        `Could not load ${file}. Run from a signed-in macOS desktop session and check launchctl. ${reason}${restored ? '' : ' Restoring the previous launch agent also failed. Inspect the file and run schedule repair.'}`,
      )
    }
    return { supported: true, installed: true, file }
  } finally {
    await lock.close()
    await unlink(lockFile)
  }
}

function createLaunchAgent({
  userDataDirectory,
  launchCommand,
  uid,
}: {
  userDataDirectory: string
  launchCommand?: string
  uid: number
}) {
  const name = `com.agent-center.external-activity.${activityKey({ parts: [userDataDirectory] }).slice(0, 12)}`
  const domain = `gui/${uid}`
  const service = `${domain}/${name}`
  const directory = join(homedir(), 'Library', 'LaunchAgents')
  const file = join(directory, `${name}.plist`)
  const command = (args: string[]) =>
    launchctl('/bin/launchctl', args, { timeout: 3000, maxBuffer: 32768 })
  const escape = (value: string) =>
    value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  const plist = `<?xml version="1.0" encoding="UTF-8"?>
${marker}
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${name}</string>
<key>ProgramArguments</key><array><string>/bin/sh</string><string>-c</string><string>${escape(`exec ${launchCommand} >/dev/null`)}</string></array>
<key>RunAtLoad</key><true/>
<key>StartInterval</key><integer>120</integer>
<key>ProcessType</key><string>Background</string>
</dict></plist>
`
  const readExisting = async () => {
    const occupied = () =>
      new Error(
        `The launch agent path is occupied by another configuration. Inspect ${file}.`,
      )
    const handle = await open(
      file,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    ).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ELOOP') throw occupied()
      if (error.code !== 'ENOENT') throw error
    })
    if (!handle) return undefined
    try {
      const info = await handle.stat()
      if (!info.isFile() || info.nlink !== 1 || info.size > 128 * 1024) throw occupied()
      const existing = await handle.readFile('utf8')
      if (!existing.includes(marker)) throw occupied()
      return existing
    } finally {
      await handle.close()
    }
  }
  const readJob = () => command(['print', service]).catch(() => undefined)
  const stopJob = async () => {
    await command(['bootout', service])
    for (let attempt = 0; attempt < 12; attempt += 1) {
      if (!(await readJob())) return
      await delay(100)
    }
    throw new Error(
      `The launch agent is still stopping. Check launchctl print ${service}, then retry.`,
    )
  }
  const startJob = async (props: { recentlyStopped: boolean }) => {
    // launchd can briefly retain the label after bootout has returned.
    for (let attempt = 0; ; attempt += 1) {
      try {
        await command(['bootstrap', domain, file])
        return
      } catch (error) {
        const cause = error as { stderr?: string }
        if (
          !props.recentlyStopped ||
          attempt >= 9 ||
          !cause.stderr?.includes('Bootstrap failed: 5')
        )
          throw error
        await delay(150)
      }
    }
  }
  return { readJob, readExisting, plist, file, directory, service, stopJob, startJob }
}
