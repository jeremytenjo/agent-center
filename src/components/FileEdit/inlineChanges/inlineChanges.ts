import { diffLines } from 'diff'
import { StateEffect, StateField, type Range } from '@codemirror/state'
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view'

export type InlineChangeLines = {
  added: number[]
  modified: number[]
  deleted: number[]
}

function lineCount(props: { text: string }): number {
  return props.text.split('\n').length
}

function clampLine(props: { line: number; total: number }): number {
  return Math.min(Math.max(props.line, 1), props.total)
}

/**
 * Maps a saved-versus-current line diff onto the current document. Removed
 * lines have no line of their own, so their marker sits on the next line.
 */
export function computeInlineChanges(props: {
  before: string
  after: string
}): InlineChangeLines {
  if (props.before === props.after) return { added: [], modified: [], deleted: [] }
  const total = lineCount({ text: props.after })
  const added: number[] = []
  const modified: number[] = []
  const deleted: number[] = []
  let newLine = 1
  let removedRun = 0
  const chunks = diffLines(props.before, props.after, {
    ignoreNewlineAtEof: true,
  })
  chunks.forEach((chunk) => {
    const count = chunk.count ?? 1
    if (chunk.removed) {
      removedRun += count
      return
    }
    if (chunk.added) {
      const paired = Math.min(removedRun, count)
      for (let offset = 0; offset < count; offset += 1) {
        if (offset < paired) modified.push(newLine + offset)
        else added.push(newLine + offset)
      }
      if (removedRun > paired) deleted.push(clampLine({ line: newLine + paired, total }))
      newLine += count
      removedRun = 0
      return
    }
    if (removedRun > 0) {
      deleted.push(clampLine({ line: newLine, total }))
      removedRun = 0
    }
    newLine += count
  })
  if (removedRun > 0) deleted.push(clampLine({ line: newLine, total }))
  const addedSet = new Set(added)
  const modifiedSet = new Set(modified)
  return {
    added: [...addedSet],
    modified: [...modifiedSet],
    deleted: [
      ...new Set(deleted.filter((line) => !addedSet.has(line) && !modifiedSet.has(line))),
    ],
  }
}

export const setInlineChanges = StateEffect.define<InlineChangeLines>()

export const inlineChanges = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, transaction) {
    let next = value.map(transaction.changes)
    for (const effect of transaction.effects) {
      if (!effect.is(setInlineChanges)) continue
      const ranges: Range<Decoration>[] = []
      const add = (lines: number[], className: string) => {
        lines.forEach((number) => {
          const line = transaction.state.doc.line(
            Math.min(Math.max(number, 1), transaction.state.doc.lines),
          )
          ranges.push(Decoration.line({ class: className }).range(line.from))
        })
      }
      add(effect.value.added, 'cm-inline-change-added')
      add(effect.value.modified, 'cm-inline-change-modified')
      add(effect.value.deleted, 'cm-inline-change-deleted')
      next = Decoration.set(ranges, true)
    }
    return next
  },
  provide: (field) => EditorView.decorations.from(field),
})

export type InlineChangeHunk = {
  id: string
  /** First current-document line the hunk touches. */
  startLine: number
  /** Last current-document line the hunk touches. */
  endLine: number
  /** First saved-document line in the removed side. */
  beforeStartLine: number
  before: string
  after: string
  additions: number
  deletions: number
  /** A deleted-only hunk at the end of the document. */
  atEnd: boolean
}

const linesIn = (text: string): number =>
  text.length === 0 ? 0 : text.replace(/\n$/, '').split('\n').length

/** Group contiguous diff chunks into hunks that the editor can preview. */
export function computeInlineChangeHunks(props: {
  before: string
  after: string
}): InlineChangeHunk[] {
  if (props.before === props.after) return []
  const total = lineCount({ text: props.after })
  const hunks: InlineChangeHunk[] = []
  let newLine = 1
  let oldLine = 1
  let pendingStart: number | null = null
  let pendingBeforeStart = 1
  let before = ''
  let after = ''
  const flush = (): void => {
    if (pendingStart === null) return
    const atEnd = !after && pendingStart > total
    const startLine = Math.min(pendingStart, total)
    const endLine = after ? Math.min(Math.max(startLine, newLine - 1), total) : startLine
    hunks.push({
      id: `${startLine}:${hunks.length}:${after.length}`,
      startLine,
      endLine,
      beforeStartLine: pendingBeforeStart,
      before,
      after,
      additions: linesIn(after),
      deletions: linesIn(before),
      atEnd,
    })
    pendingStart = null
    before = ''
    after = ''
  }
  for (const chunk of diffLines(props.before, props.after, {
    ignoreNewlineAtEof: true,
  })) {
    const count = chunk.count ?? 1
    if (chunk.removed) {
      if (pendingStart === null) {
        pendingStart = newLine
        pendingBeforeStart = oldLine
      }
      before += chunk.value
      oldLine += count
      continue
    }
    if (chunk.added) {
      if (pendingStart === null) {
        pendingStart = newLine
        pendingBeforeStart = oldLine
      }
      after += chunk.value
      newLine += count
      continue
    }
    flush()
    newLine += count
    oldLine += count
  }
  flush()
  return hunks
}

export function hunkAtLine(props: {
  hunks: InlineChangeHunk[]
  line: number
}): InlineChangeHunk | undefined {
  return props.hunks.find(
    (hunk) =>
      props.line >= hunk.startLine &&
      props.line <= Math.max(hunk.endLine, hunk.startLine),
  )
}
