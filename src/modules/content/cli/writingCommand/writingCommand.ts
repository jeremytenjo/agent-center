import { realpathSync } from 'node:fs'
import { extname, isAbsolute, relative, resolve, sep } from 'node:path'
import { writingTextLimit } from '../../../../schemas/writing.schema'
import {
  contentError,
  readContentFile,
} from '../../core/content/contentRepository/utils/contentFiles'
import { ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import {
  writingRequest,
  writingRequestLimit,
} from '../../core/writing/writingRequest/writingRequest'
import {
  getBooleanFlag,
  getStringFlag,
  type ParsedArgs,
} from '../../../../cli/parseArgs/parseArgs'
import type { CommandResult } from '../../../../cli/commands/types'

function readSelectedText(props: { cwd: string; path: string; limit: number }): {
  text: string
} {
  const absolute = resolve(props.cwd, props.path)
  if (!isAbsolute(props.path)) {
    if (props.path.split(sep).includes('..'))
      contentError({
        code: ERROR_CODES.repositoryBoundary,
        message: 'Relative import paths cannot use parent directory segments.',
      })
    const local = relative(realpathSync(props.cwd), realpathSync(absolute))
    if (local === '..' || local.startsWith('..' + sep) || isAbsolute(local))
      contentError({
        code: ERROR_CODES.repositoryBoundary,
        message:
          'Relative import files must stay in the current directory. Select an absolute path for another location.',
      })
  }
  const { bytes } = readContentFile({ path: absolute, limit: props.limit })
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
  } catch {
    contentError({
      code: ERROR_CODES.invalidArguments,
      message: 'Import files must be valid UTF-8 text.',
    })
  }
}

function parsePayload(props: { text: string }): { payload: Record<string, unknown> } {
  try {
    const payload: unknown = JSON.parse(props.text)
    if (payload && typeof payload === 'object' && !Array.isArray(payload))
      return { payload: payload as Record<string, unknown> }
  } catch {
    // Use the same error for malformed JSON and an unexpected payload shape.
  }
  contentError({
    code: ERROR_CODES.invalidArguments,
    message: 'Supply a JSON object for the writing operation.',
  })
}

export async function runWritingCommand(props: {
  root: string
  cwd: string
  args: ParsedArgs
}): Promise<CommandResult> {
  const operation = props.args.positionals[1]
  if (!operation || props.args.positionals.length > 2)
    contentError({
      code: ERROR_CODES.invalidArguments,
      message: 'Specify one writing operation, such as profile.list.',
    })
  const inline = getStringFlag({ args: props.args, name: 'data' })
  const payloadPath = getStringFlag({ args: props.args, name: 'data-file' })
  if (inline !== undefined && payloadPath)
    contentError({
      code: ERROR_CODES.invalidArguments,
      message: 'Use either --data or --data-file.',
    })
  const { payload } = parsePayload({
    text: payloadPath
      ? readSelectedText({
          cwd: props.cwd,
          path: payloadPath,
          limit: writingRequestLimit,
        }).text
      : (inline ?? '{}'),
  })
  if ('operation' in payload)
    contentError({
      code: ERROR_CODES.invalidArguments,
      message: 'Specify the operation as the command argument.',
    })
  const textFile = getStringFlag({ args: props.args, name: 'text-file' })
  if (textFile) {
    const input = payload.input
    if (
      (operation !== 'example.create' && operation !== 'example.update') ||
      !input ||
      typeof input !== 'object' ||
      Array.isArray(input) ||
      'text' in input
    )
      contentError({
        code: ERROR_CODES.invalidArguments,
        message: 'Use --text-file with example metadata and omit input.text.',
      })
    if (!['.md', '.markdown', '.txt'].includes(extname(textFile).toLowerCase()))
      contentError({
        code: ERROR_CODES.invalidArguments,
        message: 'Select a Markdown or text file.',
      })
    const { text } = readSelectedText({
      cwd: props.cwd,
      path: textFile,
      limit: writingTextLimit,
    })
    payload.input = { ...input, text }
  }
  if (getBooleanFlag({ args: props.args, name: 'confirm-human' })) payload.confirm = true
  let request: Record<string, unknown> = { ...payload, operation }
  if (operation === 'profile.import' && payloadPath && !('input' in payload)) {
    const fromExport =
      Object.keys(payload).length === 2 &&
      'profile' in payload &&
      'sourceVersion' in payload
    request = { operation, input: fromExport ? payload.profile : payload }
  }
  const data = await writingRequest({ root: props.root, request })
  return { data, human: JSON.stringify(data, null, 2) }
}
