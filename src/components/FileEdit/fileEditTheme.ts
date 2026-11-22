import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { EditorView } from '@codemirror/view'
import { tags } from '@lezer/highlight'

export const fileEditTheme = [
  EditorView.theme(
    {
      '&': {
        height: '100%',
        fontSize: '14px',
        color: 'var(--foreground)',
        backgroundColor: 'var(--background)',
      },
      '&.cm-focused': { outline: 'none' },
      '.cm-scroller': { overflow: 'auto', fontFamily: 'var(--font-mono)' },
      '.cm-content': { caretColor: 'var(--foreground)' },
      '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--foreground)' },
      '.cm-gutters': {
        color: 'var(--muted-foreground)',
        backgroundColor: 'var(--background)',
        border: 'none',
      },
      '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'var(--muted)' },
      '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionLayer .cm-selectionBackground, .cm-content ::selection':
        { backgroundColor: 'var(--accent)' },
      '.cm-matchingBracket': {
        backgroundColor: 'var(--accent)',
        outline: '1px solid var(--border)',
      },
      '.cm-tooltip': {
        color: 'var(--popover-foreground)',
        backgroundColor: 'var(--popover)',
        borderColor: 'var(--border)',
      },
      '.cm-tooltip-autocomplete > ul > li[aria-selected]': {
        color: 'var(--accent-foreground)',
        backgroundColor: 'var(--accent)',
      },
    },
    { dark: true },
  ),
  syntaxHighlighting(
    HighlightStyle.define([
      {
        tag: [tags.keyword, tags.modifier, tags.controlKeyword],
        color: 'var(--chart-4)',
      },
      {
        tag: [tags.string, tags.special(tags.string)],
        color: 'var(--syntax-string)',
      },
      { tag: tags.regexp, color: 'var(--chart-2)' },
      { tag: [tags.number, tags.bool, tags.null, tags.atom], color: 'var(--chart-3)' },
      {
        tag: [tags.function(tags.variableName), tags.function(tags.propertyName)],
        color: 'var(--chart-1)',
      },
      { tag: tags.variableName, color: 'var(--chart-1)' },
      { tag: [tags.typeName, tags.className, tags.namespace], color: 'var(--chart-3)' },
      {
        tag: [tags.comment, tags.lineComment, tags.blockComment],
        color: 'var(--muted-foreground)',
        fontStyle: 'italic',
      },
      { tag: tags.heading, color: 'var(--chart-1)', fontWeight: '600' },
      { tag: tags.strong, color: 'var(--chart-3)', fontWeight: '600' },
      { tag: tags.emphasis, color: 'var(--chart-4)', fontStyle: 'italic' },
      { tag: [tags.monospace, tags.propertyName], color: 'var(--chart-2)' },
      {
        tag: [
          tags.processingInstruction,
          tags.labelName,
          tags.contentSeparator,
          tags.meta,
        ],
        color: 'var(--chart-4)',
      },
      { tag: [tags.link, tags.url], color: 'var(--chart-1)' },
      { tag: [tags.invalid], color: 'var(--destructive)' },
    ]),
  ),
]
