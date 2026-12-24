import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { EditorView } from '@codemirror/view'
import { tags } from '@lezer/highlight'

export const fileEditTheme = [
  EditorView.theme(
    {
      '&': {
        height: '100%',
        fontSize: '12px',
        color: 'var(--foreground)',
        backgroundColor: 'var(--background)',
      },
      '&.cm-focused': { outline: 'none' },
      '.cm-scroller': { overflow: 'auto', fontFamily: 'var(--font-mono)' },
      '.cm-content': { caretColor: 'var(--foreground)' },
      '.cm-content[style*="crosshair"]': { cursor: 'text !important' },
      '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--foreground)' },
      '.cm-definition-link': {
        color: 'var(--chart-1)',
        textDecoration: 'underline',
        textUnderlineOffset: '3px',
        cursor: 'pointer !important',
      },
      '.cm-gutters': {
        color: 'var(--muted-foreground)',
        backgroundColor: 'var(--background)',
        border: 'none',
      },
      '.cm-activeLine': {
        backgroundColor: 'color-mix(in srgb, var(--foreground) 4%, transparent)',
      },
      '.cm-activeLineGutter': { backgroundColor: 'var(--muted)' },
      '.cm-inline-change-added': {
        backgroundColor: 'color-mix(in srgb, var(--success) 12%, transparent)',
        boxShadow: 'inset 2px 0 0 var(--success)',
      },
      '.cm-inline-change-modified': {
        backgroundColor: 'color-mix(in srgb, var(--info) 12%, transparent)',
        boxShadow: 'inset 2px 0 0 var(--info)',
      },
      '.cm-inline-change-deleted': {
        boxShadow: 'inset 2px 0 0 var(--destructive)',
      },
      '.cm-inline-diagnostic': {
        display: 'inline-block',
        maxWidth: 'min(70ch, 100%)',
        marginLeft: '1.5ch',
        padding: '1px 6px',
        borderRadius: 'var(--radius)',
        fontSize: '0.82em',
        lineHeight: '1.5',
        whiteSpace: 'pre-wrap',
        overflowWrap: 'anywhere',
      },
      '.cm-inline-diagnostic-error': {
        color: 'var(--destructive)',
        backgroundColor: 'color-mix(in srgb, var(--destructive) 16%, var(--background))',
      },
      '.cm-inline-diagnostic-warning': {
        color: 'var(--warning)',
        backgroundColor: 'color-mix(in srgb, var(--warning) 16%, var(--background))',
      },
      '.cm-inline-diagnostic-info, .cm-inline-diagnostic-hint': {
        color: 'var(--muted-foreground)',
        backgroundColor:
          'color-mix(in srgb, var(--muted-foreground) 16%, var(--background))',
      },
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
      '.cm-tooltip-lint': { maxWidth: 'min(560px, 90vw)' },
      '.cm-tooltip-lint .cm-diagnostic': {
        padding: '6px 8px',
        color: 'var(--popover-foreground)',
      },
      '.cm-tooltip-lint .cm-diagnostic-error': {
        borderLeftColor: 'var(--destructive)',
      },
      '.cm-tooltip-lint .cm-diagnostic-warning': {
        borderLeftColor: 'var(--warning)',
      },
      '.cm-tooltip-lint .cm-diagnosticSource': {
        color: 'var(--muted-foreground)',
      },
      '.cm-tooltip-autocomplete > ul > li[aria-selected]': {
        color: 'var(--accent-foreground)',
        backgroundColor: 'var(--accent)',
      },
      '.cm-panels': {
        backgroundColor: 'var(--muted)',
        color: 'var(--foreground)',
        borderColor: 'var(--border)',
      },
      '.cm-panels.cm-panels-top': {
        borderBottom: '1px solid var(--border)',
      },
      '.cm-panels.cm-panels-bottom': {
        borderTop: '1px solid var(--border)',
      },
      '.cm-search': {
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: '6px',
        padding: '6px 10px',
        fontSize: '12px',
        fontFamily: 'var(--font-sans)',
      },
      '.cm-search input.cm-textfield': {
        backgroundColor: 'var(--background)',
        color: 'var(--foreground)',
        border: '1px solid var(--border)',
        borderRadius: 'var(--radius)',
        padding: '3px 8px',
        fontSize: '12px',
        outline: 'none',
      },
      '.cm-search input.cm-textfield:focus': {
        borderColor: 'var(--ring)',
      },
      '.cm-search button.cm-button': {
        backgroundImage: 'none',
        backgroundColor: 'var(--secondary)',
        color: 'var(--secondary-foreground)',
        border: '1px solid var(--border)',
        borderRadius: 'var(--radius)',
        padding: '3px 8px',
        fontSize: '12px',
        cursor: 'pointer',
      },
      '.cm-search button.cm-button:hover': {
        backgroundColor: 'var(--accent)',
        color: 'var(--accent-foreground)',
      },
      '.cm-search label': {
        display: 'inline-flex',
        alignItems: 'center',
        gap: '4px',
        fontSize: '12px',
        color: 'var(--muted-foreground)',
      },
      '.cm-search button[name=close]': {
        color: 'var(--muted-foreground)',
        cursor: 'pointer',
      },
      '.cm-panel.cm-panel-lint ul': {
        maxHeight: '180px',
        overflowY: 'auto',
      },
      '.cm-panel.cm-panel-lint li': {
        padding: '4px 10px',
        fontSize: '12px',
      },
      '.cm-panel.cm-panel-lint [aria-selected]': {
        backgroundColor: 'var(--accent)',
        color: 'var(--accent-foreground)',
      },
      '.cm-highlightSpace': {
        backgroundImage:
          'radial-gradient(circle at 50% 55%, color-mix(in oklab, var(--muted-foreground) 45%, transparent) 1px, transparent 1.2px)',
      },
      '.cm-highlightTab': {
        backgroundImage:
          'linear-gradient(to right, transparent 2px, color-mix(in oklab, var(--muted-foreground) 35%, transparent) 2px, color-mix(in oklab, var(--muted-foreground) 35%, transparent) calc(100% - 2px), transparent calc(100% - 2px))',
        backgroundSize: '100% 1px',
        backgroundPosition: '0 55%',
        backgroundRepeat: 'no-repeat',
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
      { tag: tags.regexp, color: 'var(--syntax-string)' },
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
