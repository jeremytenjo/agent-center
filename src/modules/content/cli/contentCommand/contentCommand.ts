import { resolve } from 'node:path'
import { ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import { contentRequest } from '../../core/content/contentRequest/contentRequest'
import {
  contentError,
  readContentFile,
} from '../../core/content/contentRepository/utils/contentFiles'
import {
  markdownLimit,
  mediaLimit,
} from '../../core/content/contentRepository/utils/contentMarkdown'
import {
  getBooleanFlag,
  getStringFlag,
  type ParsedArgs,
} from '../../../../cli/parseArgs/parseArgs'
import type { CommandResult } from '../../../../cli/commands/types'
import { runConnectKeyCommand } from '../connectKeyCommand/connectKeyCommand'

export async function runContentCommand(props: {
  root: string
  cwd: string
  args: ParsedArgs
}): Promise<CommandResult> {
  const flag = (name: string) => getStringFlag({ args: props.args, name })
  const toggle = (name: string) => getBooleanFlag({ args: props.args, name })
  const [_, action, id] = props.args.positionals
  if (action === 'connect-key')
    return runConnectKeyCommand({ root: props.root, args: props.args })
  const projectId = flag('project')
  const featureId = flag('feature')
  let request: unknown
  let attachment: Buffer | undefined
  if (!action || action === 'list') {
    const limit = flag('limit')
    const offset = flag('offset')
    request = {
      operation: 'list',
      projectId,
      all: toggle('all'),
      filters: {
        featureId,
        type: flag('type'),
        status: flag('status'),
        tag: flag('tag'),
        context: flag('context'),
        since: flag('since'),
        until: flag('until'),
        search: flag('search'),
        limit: limit === undefined ? undefined : Number(limit),
        offset: offset === undefined ? undefined : Number(offset),
      },
    }
  } else if (['show', 'evidence', 'rebuild'].includes(action)) {
    request =
      action === 'rebuild'
        ? { operation: 'rebuild', projectId }
        : { operation: action === 'show' ? 'load' : 'evidence', projectId, id }
  } else {
    const expected = flag('expected')
    let mutation: unknown
    if (action === 'create' || action === 'update') {
      const { body, fields } = readPostFields({ flag, cwd: props.cwd })
      mutation =
        action === 'create'
          ? {
              action,
              category: 'posts',
              featureId,
              fields,
              body,
              slug: flag('slug'),
            }
          : { action, id, expected, fields, body }
    } else if (action === 'attach' || action === 'import-media') {
      const source = flag('file')
      if (!source)
        contentError({
          message: 'Specify --file for the local media source.',
          code: ERROR_CODES.invalidArguments,
        })
      attachment = readContentFile({
        path: resolve(props.cwd, source),
        limit: mediaLimit,
      }).bytes
      mutation = { action: 'attach', id, expected, name: flag('name') }
    } else if (action === 'rename')
      mutation = { action, id, expected, slug: flag('slug') }
    else if (action === 'archive') mutation = { action, id, expected }
    else if (action === 'restore')
      mutation = { action, id, expected, status: flag('status') }
    else if (action === 'reassociate') {
      if (toggle('standalone') === Boolean(featureId))
        contentError({
          message: 'Specify --feature <id> or --standalone.',
          code: ERROR_CODES.invalidArguments,
        })
      mutation = { action, id, expected, featureId: featureId ?? null }
    } else if (action === 'remove')
      mutation = { action, id, expected, confirm: toggle('confirm-human') }
    else if (action === 'rename-media')
      mutation = { action, id, expected, name: flag('name'), to: flag('to') }
    else if (action === 'remove-media')
      mutation = {
        action,
        id,
        expected,
        name: flag('name'),
        confirm: toggle('confirm-human'),
      }
    else
      contentError({
        message: 'See ac --help for content commands.',
        code: ERROR_CODES.invalidArguments,
      })
    request = { operation: 'mutate', projectId, mutation }
  }
  const data = await contentRequest({ root: props.root, request, attachment })
  const human =
    'entries' in data
      ? [
          ...data.entries.map((entry) =>
            [
              entry.id ?? '(invalid)',
              entry.status ?? '',
              entry.title ?? '',
              entry.path,
            ].join('  '),
          ),
          ...data.entries.flatMap((entry) =>
            entry.diagnostics.map(
              (diagnostic) => diagnostic.path + '  ' + diagnostic.message,
            ),
          ),
          ...data.diagnostics.map(
            (diagnostic) =>
              (diagnostic.path ? diagnostic.path + '  ' : '') + diagnostic.message,
          ),
          ...(data.nextOffset === undefined
            ? []
            : ['More results at --offset ' + data.nextOffset]),
        ].join('\n') || 'No content entries.'
      : 'entry' in data && data.entry
        ? [
            data.entry.id + '  ' + data.entry.path,
            'Edit token ' + data.entry.token,
            ...data.entry.media.map((asset) => `${asset.name}  ${asset.size} bytes`),
            ...data.entry.diagnostics.map(
              (diagnostic) => diagnostic.path + '  ' + diagnostic.message,
            ),
            ...(action === 'show' ? ['', data.entry.body] : []),
          ].join('\n')
        : JSON.stringify(data, null, 2)
  return { data, human }
}

function readPostFields({
  flag,
  cwd,
}: {
  flag: (name: string) => string | undefined
  cwd: string
}) {
  let fields: Record<string, unknown> = {}
  const value = flag('fields')
  if (value) {
    try {
      const parsed: unknown = JSON.parse(value)
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
        throw new Error('Expected a JSON object.')
      fields = parsed as Record<string, unknown>
    } catch {
      contentError({
        message: 'Pass a JSON object to --fields.',
        code: ERROR_CODES.invalidArguments,
      })
    }
  }
  const title = flag('title')
  const type = flag('type')
  const status = flag('status')
  if (title !== undefined) fields.title = title
  if (type !== undefined) fields.type = type
  if (status !== undefined) fields.status = status
  const bodyPath = flag('body-file')
  if (bodyPath && flag('body') !== undefined)
    contentError({
      message: 'Use --body or --body-file.',
      code: ERROR_CODES.invalidArguments,
    })
  const body = bodyPath
    ? new TextDecoder('utf-8', { fatal: true }).decode(
        readContentFile({ path: resolve(cwd, bodyPath), limit: markdownLimit }).bytes,
      )
    : flag('body')
  return { fields, body }
}
