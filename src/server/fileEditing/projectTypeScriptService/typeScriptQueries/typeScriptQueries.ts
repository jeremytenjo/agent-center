import {
  assertTypeScriptFile,
  withLanguageService,
  realPathOrSelf,
  inside,
} from '../typeScriptLanguageService/typeScriptLanguageService'
import ts from 'typescript'
import { resolve, relative, sep } from 'node:path'
import { realpathSync } from 'node:fs'
import { readProjectFile } from '../../../../core/repositories/projectFiles/projectFiles'

export async function findProjectCompletions(props: {
  root: string
  path: string
  text: string
  position: number
}): Promise<{ from: number; to: number; options: ProjectCompletionOption[] } | null> {
  if (!/\.[cm]?[jt]sx?$/i.test(props.path)) return null
  if (
    !Number.isInteger(props.position) ||
    props.position < 0 ||
    props.position > props.text.length
  )
    throw new Error('Invalid editor position.')
  const target = realPathOrSelf(await assertTypeScriptFile(props))
  let queryText = props.text
  let queryPosition = props.position
  if (queryPosition === props.text.length && props.text.endsWith('.')) {
    queryText = `${props.text}x`
    queryPosition = queryText.length - 1
  }
  const { from: prefixFrom, prefix } = identifierPrefixAt(props.text, props.position)
  const lowerPrefix = prefix.toLowerCase()
  return withLanguageService({
    root: props.root,
    target,
    text: queryText,
    run: (service) => {
      const requestPosition = queryPosition
      const triggerDot =
        requestPosition > 0 &&
        requestPosition <= queryText.length &&
        queryText[requestPosition - 1] === '.'
      const info = service.getCompletionsAtPosition(target, requestPosition, {
        includeExternalModuleExports: !triggerDot && lowerPrefix.length >= 2,
        includeInsertTextCompletions: true,
        ...(triggerDot
          ? {
              triggerCharacter: '.',
              triggerKind: ts.CompletionTriggerKind.TriggerCharacter,
            }
          : {}),
      })
      if (!info?.entries.length) return null
      const span = info.optionalReplacementSpan
      const from = span
        ? Math.max(0, Math.min(span.start, props.text.length))
        : triggerDot
          ? props.position
          : prefixFrom
      const to = span
        ? Math.max(from, Math.min(span.start + span.length, props.text.length))
        : props.position
      const filtered = lowerPrefix
        ? info.entries
            .filter((entry) => entry.name.toLowerCase().includes(lowerPrefix))
            .sort((left, right) => {
              const leftStarts = left.name.toLowerCase().startsWith(lowerPrefix) ? 0 : 1
              const rightStarts = right.name.toLowerCase().startsWith(lowerPrefix) ? 0 : 1
              if (leftStarts !== rightStarts) return leftStarts - rightStarts
              return left.sortText.localeCompare(right.sortText)
            })
        : [...info.entries].sort((left, right) =>
            left.sortText.localeCompare(right.sortText),
          )
      const options = filtered.slice(0, 60).map((entry) => {
        const source = entry.sourceDisplay
          ? ts.displayPartsToString(entry.sourceDisplay)
          : typeof entry.source === 'string'
            ? entry.source
            : ''
        const detail = source.trim() || undefined
        return {
          label: entry.name,
          type: completionTypeFor(String(entry.kind)),
          detail,
          apply: entry.insertText || entry.name,
        }
      })
      return options.length ? { from, to, options } : null
    },
  })
}

export async function findProjectDefinition(props: {
  root: string
  path: string
  text: string
  position: number
}): Promise<{ definition: { path: string; line: number; column: number } | null }> {
  if (!/\.[cm]?[jt]sx?$/i.test(props.path)) return { definition: null }
  if (
    !Number.isInteger(props.position) ||
    props.position < 0 ||
    props.position > props.text.length
  )
    throw new Error('Invalid editor position.')
  const target = realPathOrSelf(await assertTypeScriptFile(props))
  const located = withLanguageService({
    root: props.root,
    target,
    text: props.text,
    run: (service, realRoot) => {
      const definitions = service.getDefinitionAtPosition(target, props.position) ?? []
      const program = service.getProgram()
      return definitions.flatMap((definition) => {
        const file = resolve(definition.fileName)
        let resolved = file
        try {
          resolved = realpathSync(file)
        } catch {
          return []
        }
        if (!inside(realRoot, resolved)) return []
        const source = program?.getSourceFile(definition.fileName)
        if (!source) return []
        const location = source.getLineAndCharacterOfPosition(definition.textSpan.start)
        const rel = relative(realRoot, resolved).split(sep).join('/')
        return [{ path: rel, line: location.line + 1, column: location.character + 1 }]
      })
    },
  })
  for (const definition of located) {
    if (!definition.path || definition.path === '..' || definition.path.startsWith('../'))
      continue
    try {
      await readProjectFile({ root: props.root, path: definition.path })
      return { definition }
    } catch {
      continue
    }
  }
  return { definition: null }
}

export async function findProjectHover(props: {
  root: string
  path: string
  text: string
  position: number
}): Promise<{ contents: string; from: number; to: number } | null> {
  if (!/\.[cm]?[jt]sx?$/i.test(props.path)) return null
  const target = realPathOrSelf(await assertTypeScriptFile(props))
  return withLanguageService({
    root: props.root,
    target,
    text: props.text,
    run: (service) => {
      const quick = service.getQuickInfoAtPosition(target, props.position)
      if (!quick) return null
      const display = ts.displayPartsToString(quick.displayParts)
      const docs = quick.documentation ? ts.displayPartsToString(quick.documentation) : ''
      const tags = (quick.tags ?? [])
        .map((tag) => `@${tag.name} ${ts.displayPartsToString(tag.text ?? [])}`)
        .join('\n')
      const contents = [display, docs, tags].filter(Boolean).join('\n\n')
      if (!contents) return null
      return {
        contents,
        from: quick.textSpan.start,
        to: quick.textSpan.start + quick.textSpan.length,
      }
    },
  })
}

export async function findProjectSignatureHelp(props: {
  root: string
  path: string
  text: string
  position: number
}): Promise<{
  label: string
  parameters: { label: string; documentation?: string }[]
  activeParameter: number
  from: number
} | null> {
  if (!/\.[cm]?[jt]sx?$/i.test(props.path)) return null
  const target = realPathOrSelf(await assertTypeScriptFile(props))
  return withLanguageService({
    root: props.root,
    target,
    text: props.text,
    run: (service) => {
      const help = service.getSignatureHelpItems(target, props.position, undefined)
      if (!help?.items.length) return null
      const item = help.items[help.selectedItemIndex ?? 0]!
      const parameters =
        item.parameters?.map((param) => ({
          label: ts.displayPartsToString(param.displayParts),
          documentation: param.documentation
            ? ts.displayPartsToString(param.documentation)
            : undefined,
        })) ?? []
      const label = [
        ...item.prefixDisplayParts,
        ...(item.parameters ?? []).flatMap((param, index) =>
          index === 0
            ? param.displayParts
            : [...(item.separatorDisplayParts ?? []), ...param.displayParts],
        ),
        ...item.suffixDisplayParts,
      ]
      return {
        label: ts.displayPartsToString(label),
        parameters,
        activeParameter: Math.min(
          help.argumentIndex ?? 0,
          Math.max(0, parameters.length - 1),
        ),
        from: help.applicableSpan.start,
      }
    },
  })
}

export function completionTypeFor(kind: string): string {
  return scriptElementKindToCompletionType[kind] ?? 'text'
}

export function identifierPrefixAt(
  text: string,
  position: number,
): { from: number; prefix: string } {
  let from = position
  while (from > 0 && /[\w$]/.test(text[from - 1]!)) from -= 1
  return { from, prefix: text.slice(from, position) }
}

export type ProjectCompletionOption = {
  label: string
  type?: string
  detail?: string
  apply?: string
  info?: string
}

export const scriptElementKindToCompletionType: Record<string, string> = {
  method: 'method',
  function: 'function',
  'local function': 'function',
  constructor: 'function',
  class: 'class',
  'local class': 'class',
  interface: 'interface',
  type: 'type',
  'type parameter': 'type',
  'primitive type': 'type',
  module: 'namespace',
  'external module name': 'namespace',
  property: 'property',
  getter: 'property',
  setter: 'property',
  'JSX attribute': 'property',
  var: 'variable',
  'local var': 'variable',
  let: 'variable',
  parameter: 'variable',
  const: 'constant',
  enum: 'enum',
  'enum member': 'enum',
  keyword: 'keyword',
  alias: 'variable',
}
