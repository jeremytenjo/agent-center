import { readFile } from 'node:fs/promises'

import type { Author } from '../../schemas/decisionDraft.schema'
import { AgentCenterError, ERROR_CODES } from '../../core/errors/AgentCenterError'
export { resolveWorktreeRoot } from '../../core/repositories/resolveWorktreeRoot/resolveWorktreeRoot'
import { getBooleanFlag, getStringFlag, type ParsedArgs } from '../parseArgs/parseArgs'
import type { Approver } from '../../core/approvals/approvalAuthority/approvalAuthority'

export function requireFeatureId(props: { args: ParsedArgs }): string {
  const id =
    props.args.positionals[2] ?? getStringFlag({ args: props.args, name: 'feature' })
  if (!id) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'A feature id is required.',
    })
  }
  return id
}

export function requireFlag(props: {
  args: ParsedArgs
  name: string
  hint: string
}): string {
  const value = getStringFlag({ args: props.args, name: props.name })
  if (!value?.trim()) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: `Missing --${props.name}. ${props.hint}`,
    })
  }
  return value
}

export async function readJsonInput(props: { args: ParsedArgs }): Promise<unknown> {
  const input = getStringFlag({ args: props.args, name: 'input' })
  if (!input) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message:
        'Missing --input <file|->. Provide a JSON object matching the documented schema.',
    })
  }
  const raw =
    input === '-'
      ? await new Promise<string>((resolve, reject) => {
          const chunks: Buffer[] = []
          process.stdin.on('data', (chunk: Buffer) => chunks.push(chunk))
          process.stdin.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
          process.stdin.on('error', reject)
        })
      : await readFile(input, 'utf8').catch((error: unknown) => {
          throw new AgentCenterError({
            code: ERROR_CODES.invalidArguments,
            message: `Could not read --input ${input}: ${(error as Error).message}`,
          })
        })
  try {
    return JSON.parse(raw)
  } catch (error) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: `--input is not valid JSON: ${(error as Error).message}`,
    })
  }
}

/**
 * Resolves proposal authorship. A feature agent receives AC_AGENT_NAME and
 * AC_AGENT_ID, so it does not need to repeat identity on every call; humans pass
 * --by. Approval still requires a separate human command.
 */
export function resolveAuthor(props: { args: ParsedArgs }): Author {
  const agentName =
    getStringFlag({ args: props.args, name: 'agent' }) ??
    process.env.AC_AGENT_NAME?.trim()
  if (agentName) {
    const agentId =
      getStringFlag({ args: props.args, name: 'agent-id' }) ??
      process.env.AC_AGENT_ID?.trim()
    const sessionId =
      getStringFlag({ args: props.args, name: 'session' }) ??
      process.env.AC_AGENT_SESSION?.trim()
    const model = getStringFlag({ args: props.args, name: 'model' })
    return {
      type: 'agent',
      id: agentName,
      ...(agentId ? { agentId } : {}),
      ...(sessionId ? { sessionId } : {}),
      ...(model ? { model } : {}),
    }
  }
  const by = getStringFlag({ args: props.args, name: 'by' })?.trim()
  if (by) return { type: 'human', id: by }
  throw new AgentCenterError({
    code: ERROR_CODES.invalidArguments,
    message: 'Provide --agent <name> (or run inside a feature agent) or --by <human>.',
  })
}

/**
 * Who is approving. `--confirm-human` records the person's approval (given
 * directly or through their explicit instruction); `--agent-approved` records
 * an agent deciding itself, which the project's `features.autonomy` or a
 * hand-off from the person must allow (`withApprovalAuthority`).
 */
export function resolveApprover(props: { args: ParsedArgs; action: string }): Approver {
  const agent = getBooleanFlag({ args: props.args, name: 'agent-approved' })
  if (!agent && !getBooleanFlag({ args: props.args, name: 'confirm-human' }))
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: `${props.action} requires --confirm-human for the person's approval, or --agent-approved when the project or the person lets agents decide it.`,
    })
  const by = requireFlag({
    args: props.args,
    name: 'by',
    hint: agent ? 'Provide the agent name.' : 'Provide the human name.',
  }).trim()
  return { by, actor: agent ? 'agent' : 'human' }
}

/** The approver's name, for commands that record the person's or an agent's approval. */
export function requireHuman(props: { args: ParsedArgs; action: string }): string {
  return resolveApprover(props).by
}
