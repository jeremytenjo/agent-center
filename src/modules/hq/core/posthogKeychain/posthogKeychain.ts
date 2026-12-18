import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'

const run = promisify(execFile)

export const POSTHOG_KEYCHAIN_SERVICE = 'Agent Center PostHog'

function assertMac(): void {
  if (process.platform !== 'darwin')
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'PostHog keys are stored in the macOS Keychain, which this system lacks.',
    })
}

function assertProjectId(props: { projectId: string }): void {
  if (!/^[a-f0-9]{12}$/.test(props.projectId))
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'Invalid HQ project id.',
    })
}

/** A project's PostHog personal API key, or null when none is saved. */
export async function readPosthogKey(props: { projectId: string }): Promise<{
  key: string | null
}> {
  assertProjectId(props)
  if (process.platform !== 'darwin') return { key: null }
  try {
    const { stdout } = await run('security', [
      'find-generic-password',
      '-s',
      POSTHOG_KEYCHAIN_SERVICE,
      '-a',
      props.projectId,
      '-w',
    ])
    const key = stdout.trim()
    return { key: key || null }
  } catch {
    return { key: null }
  }
}

/** Saves a project's PostHog key in the Keychain; it is never written to disk. */
export async function writePosthogKey(props: {
  projectId: string
  key: string
}): Promise<{ saved: true }> {
  assertMac()
  assertProjectId(props)
  const key = props.key.trim()
  if (!/^ph[a-z]_[A-Za-z0-9_-]{8,200}$/.test(key))
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'Paste a PostHog personal API key (it starts with phx_).',
    })
  await run('security', [
    'add-generic-password',
    '-U',
    '-s',
    POSTHOG_KEYCHAIN_SERVICE,
    '-a',
    props.projectId,
    '-w',
    key,
  ])
  return { saved: true }
}

export async function deletePosthogKey(props: { projectId: string }): Promise<{
  deleted: true
}> {
  assertMac()
  assertProjectId(props)
  await run('security', [
    'delete-generic-password',
    '-s',
    POSTHOG_KEYCHAIN_SERVICE,
    '-a',
    props.projectId,
  ]).catch(() => undefined)
  return { deleted: true }
}
