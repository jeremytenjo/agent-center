import ts from 'typescript'

import {
  assertTypeScriptFile,
  withLanguageService,
} from './typeScriptLanguageService/typeScriptLanguageService'
import { realPathOrSelf } from './typeScriptLanguageService/typeScriptLanguageService'

export type DocumentSymbol = {
  name: string
  kind: string
  line: number
  children: DocumentSymbol[]
}

function mapNavigationTree(
  node: ts.NavigationTree,
  source: ts.SourceFile,
): DocumentSymbol {
  const line = node.spans[0]
    ? source.getLineAndCharacterOfPosition(node.spans[0].start).line + 1
    : 1
  return {
    name: node.text,
    kind: String(node.kind),
    line,
    children: (node.childItems ?? []).map((child) => mapNavigationTree(child, source)),
  }
}

export async function findProjectDocumentSymbols(props: {
  root: string
  path: string
  text: string
}): Promise<DocumentSymbol[]> {
  if (!/\.[cm]?[jt]sx?$/i.test(props.path)) return []
  const target = realPathOrSelf(await assertTypeScriptFile(props))
  return withLanguageService({
    root: props.root,
    target,
    text: props.text,
    run: (service) => {
      const source = service.getProgram()?.getSourceFile(target)
      if (!source) return []
      const tree = service.getNavigationTree(target)
      return tree.childItems?.map((child) => mapNavigationTree(child, source)) ?? []
    },
  })
}

export type CodeAction = {
  title: string
  edits: { from: number; to: number; insert: string }[]
}

function editsFromFileChanges(
  changes: readonly ts.FileTextChanges[],
  target: string,
): CodeAction['edits'] {
  const realTarget = realPathOrSelf(target)
  const edits: CodeAction['edits'] = []
  changes.forEach((change) => {
    if (realPathOrSelf(change.fileName) !== realTarget) return
    change.textChanges.forEach((textChange) => {
      edits.push({
        from: textChange.span.start,
        to: textChange.span.start + textChange.span.length,
        insert: textChange.newText,
      })
    })
  })
  return edits
}

export async function findProjectCodeActions(props: {
  root: string
  path: string
  text: string
  position: number
}): Promise<CodeAction[]> {
  if (!/\.[cm]?[jt]sx?$/i.test(props.path)) return []
  const target = realPathOrSelf(await assertTypeScriptFile(props))
  return withLanguageService({
    root: props.root,
    target,
    text: props.text,
    run: (service) => {
      const program = service.getProgram()
      const source = program?.getSourceFile(target)
      if (!source) return []
      const diagnostics = [
        ...program!.getSyntacticDiagnostics(source),
        ...program!.getSemanticDiagnostics(source),
      ].filter((diagnostic) => {
        const start = diagnostic.start ?? 0
        const end = start + (diagnostic.length ?? 0)
        return props.position >= start && props.position <= end
      })
      const formatOptions: ts.FormatCodeSettings = {}
      const preferences: ts.UserPreferences = {
        includeCompletionsForModuleExports: true,
        importModuleSpecifierPreference: 'shortest',
      }
      const fixes = service.getCodeFixesAtPosition(
        target,
        props.position,
        Math.min(props.position + 1, props.text.length),
        diagnostics.map((diagnostic) => diagnostic.code),
        formatOptions,
        preferences,
      )
      const actions: CodeAction[] = []
      fixes.slice(0, 20).forEach((fix) => {
        const edits = editsFromFileChanges(fix.changes, target)
        if (edits.length) actions.push({ title: fix.description || fix.fixName, edits })
      })
      return actions
    },
  })
}

export async function organizeProjectImports(props: {
  root: string
  path: string
  text: string
}): Promise<{ text: string } | null> {
  if (!/\.[cm]?[jt]sx?$/i.test(props.path)) return null
  const target = realPathOrSelf(await assertTypeScriptFile(props))
  return withLanguageService({
    root: props.root,
    target,
    text: props.text,
    run: (service) => {
      const changes = service.organizeImports({ type: 'file', fileName: target }, {}, {})
      const edits = editsFromFileChanges(changes, target).sort((a, b) => b.from - a.from)
      if (!edits.length) return { text: props.text }
      let next = props.text
      edits.forEach((edit) => {
        next = next.slice(0, edit.from) + edit.insert + next.slice(edit.to)
      })
      return { text: next }
    },
  })
}

export async function diagnoseTypeScriptFile(props: {
  root: string
  path: string
  text: string
}): Promise<
  {
    from: number
    to: number
    severity: 'error' | 'warning'
    message: string
    source: string
  }[]
> {
  if (!/\.[cm]?[jt]sx?$/i.test(props.path)) return []
  const target = realPathOrSelf(await assertTypeScriptFile(props))
  return withLanguageService({
    root: props.root,
    target,
    text: props.text,
    run: (service) => {
      const program = service.getProgram()
      const source = program?.getSourceFile(target)
      if (!source) return []
      const diagnostics = [
        ...program!.getSyntacticDiagnostics(source),
        ...program!.getSemanticDiagnostics(source),
      ]
      return diagnostics.slice(0, 200).map((diagnostic) => ({
        from: diagnostic.start ?? 0,
        to: (diagnostic.start ?? 0) + Math.max(diagnostic.length ?? 1, 1),
        severity:
          diagnostic.category === ts.DiagnosticCategory.Error
            ? ('error' as const)
            : ('warning' as const),
        message: ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'),
        source: 'TypeScript',
      }))
    },
  })
}
