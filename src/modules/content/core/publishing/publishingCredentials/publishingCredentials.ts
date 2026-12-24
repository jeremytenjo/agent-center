import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { z } from 'zod'
import { PublishingFailure } from '../publishingAdapters/publishingAdapters'

const run = promisify(execFile)
const token = z
  .string()
  .min(8)
  .max(8192)
  .regex(/^[!-~]+$/)
export const storedPublishingCredential = z.object({
  accessToken: token,
  expiresAt: z.number().int().positive().optional(),
  scopes: z.array(z.string().max(80)).max(30).optional(),
  refreshToken: token.optional(),
  clientId: z
    .string()
    .regex(/^[a-zA-Z0-9._-]{6,180}$/)
    .optional(),
})
export type StoredPublishingCredential = z.infer<typeof storedPublishingCredential>
export type CredentialReader = (props: {
  destination: string
  reference: string
}) => Promise<{ credential: StoredPublishingCredential }>

export const readPublishingCredential: CredentialReader = async (props) => {
  if (process.platform !== 'darwin')
    throw new PublishingFailure(
      'auth',
      'API accounts require macOS Keychain. Manual publication is available.',
    )
  const result = await run(
    '/usr/bin/security',
    [
      'find-generic-password',
      '-s',
      'Agent Center Publishing ' + props.destination,
      '-a',
      props.reference,
      '-w',
    ],
    { timeout: 7000, maxBuffer: 32_768 },
  ).catch(() => undefined)
  const raw = result?.stdout.trim()
  try {
    if (!raw) throw new Error()
    return {
      credential: storedPublishingCredential.parse(
        raw.startsWith('{') ? JSON.parse(raw) : { accessToken: raw },
      ),
    }
  } catch {
    throw new PublishingFailure(
      'auth',
      'The Keychain credential is missing, locked or invalid. Reauthorize it before publishing.',
    )
  }
}

export async function writePublishingCredential(props: {
  destination: string
  reference: string
  credential: StoredPublishingCredential
}) {
  if (process.platform !== 'darwin')
    throw new PublishingFailure('auth', 'API accounts require macOS Keychain.')
  const quote = (value: string) => '"' + value.replace(/["\\]/g, '\\$&') + '"'
  // Feed the security command directly. The secret never appears in argv, shell history, or output.
  const command = [
    'add-generic-password',
    '-U',
    '-s',
    quote('Agent Center Publishing ' + props.destination),
    '-a',
    quote(props.reference),
    '-w',
    quote(JSON.stringify(props.credential)),
  ].join(' ')
  await new Promise<void>((resolve, reject) => {
    const child = spawn('/usr/bin/security', ['-i'], {
      stdio: ['pipe', 'ignore', 'ignore'],
      timeout: 7000,
    })
    const failure = () =>
      reject(
        new PublishingFailure(
          'auth',
          'Could not save the publishing credential in Keychain.',
        ),
      )
    child.once('error', failure)
    child.once('exit', (code) => (code === 0 ? resolve() : failure()))
    child.stdin.once('error', failure)
    child.stdin.end(command + '\n')
  })
  const { credential } = await readPublishingCredential(props)
  if (
    credential.accessToken !== props.credential.accessToken ||
    credential.refreshToken !== props.credential.refreshToken
  )
    throw new PublishingFailure(
      'auth',
      'Keychain did not retain the publishing credential.',
    )
  return { saved: true }
}

/** Removes a saved credential; a missing item is already removed. */
export async function deletePublishingCredential(props: {
  destination: string
  reference: string
}) {
  if (process.platform !== 'darwin') return { deleted: false }
  await run(
    '/usr/bin/security',
    [
      'delete-generic-password',
      '-s',
      'Agent Center Publishing ' + props.destination,
      '-a',
      props.reference,
    ],
    { timeout: 7000, maxBuffer: 32_768 },
  ).catch(() => undefined)
  return { deleted: true }
}
