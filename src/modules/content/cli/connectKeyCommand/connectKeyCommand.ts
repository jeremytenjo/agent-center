import { ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import { getStringFlag, type ParsedArgs } from '../../../../cli/parseArgs/parseArgs'
import type { CommandResult } from '../../../../cli/commands/types'
import { contentError } from '../../core/content/contentRepository/utils/contentFiles'
import { publishingRequest } from '../../core/publishing/publishingRequest/publishingRequest'

async function readStdinSecret(props: {
  stdin?: NodeJS.ReadableStream & { isTTY?: boolean }
}): Promise<{ secret: string }> {
  const stream = props.stdin ?? process.stdin
  if (stream.isTTY) return { secret: '' }
  const chunks: Buffer[] = []
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)))
  }
  return { secret: Buffer.concat(chunks).toString('utf8').trim() }
}

/**
 * Connects an API publishing destination (such as Bluesky or Dev.to) by
 * verifying the handle/key against the provider, saving the secret into macOS
 * Keychain, and upgrading any matching computer-use account in place. Reads
 * the secret from stdin by default so it stays out of process arguments.
 */
export async function runConnectKeyCommand(props: {
  root: string
  args: ParsedArgs
  stdin?: NodeJS.ReadableStream & { isTTY?: boolean }
}): Promise<CommandResult> {
  const flag = (name: string) => getStringFlag({ args: props.args, name })
  const destination = flag('destination')
  if (!destination)
    contentError({
      message: 'Specify --destination <id> (for example bluesky or dev-to).',
      code: ERROR_CODES.invalidArguments,
    })
  const rawOwnership = flag('ownership') ?? (flag('project') ? 'project' : 'personal')
  if (rawOwnership !== 'personal' && rawOwnership !== 'project')
    contentError({
      message: 'Specify --ownership personal or --ownership project.',
      code: ERROR_CODES.invalidArguments,
    })
  const secret =
    flag('secret')?.trim() || (await readStdinSecret({ stdin: props.stdin })).secret
  if (!secret)
    contentError({
      message: 'Provide the API key or app password via stdin (or --secret).',
      code: ERROR_CODES.invalidArguments,
    })
  const target = flag('target')?.trim()
  const projectId = flag('project')?.trim()
  const result = (await publishingRequest({
    root: props.root,
    trusted: true,
    request: {
      operation: 'connect-key',
      destination,
      secret,
      ...(target ? { target } : {}),
      ...(projectId ? { projectId } : {}),
      ownership: rawOwnership,
    },
  })) as { account?: { displayName?: string; username?: string; mode?: string } }
  const account = result.account
  const label = account?.username
    ? '@' + account.username
    : (account?.displayName ?? destination)
  return {
    data: result,
    human: `Connected ${destination} as ${label} (${account?.mode ?? 'api'}). Saved in macOS Keychain.`,
  }
}
