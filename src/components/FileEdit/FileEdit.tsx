import { useEffect, useRef, useState, type RefObject } from 'react'
import { ChevronDownIcon, ChevronUpIcon, Undo2Icon, XIcon } from 'lucide-react'
import { EditorView, keymap } from '@codemirror/view'
import { EditorSelection, EditorState } from '@codemirror/state'
import { basicSetup } from 'codemirror'
import { forceLinting, lintGutter, lintKeymap, linter } from '@codemirror/lint'
import { apiGet, apiPost } from '../../utils/api'
import { getActiveWorkspaceId } from '../../lib/workspaceScope/workspaceScope'
import { Button } from '../ui/button'
import { FileBreadcrumbs } from './FileBreadcrumbs'
import { fileEditLanguage } from './fileEditLanguage'
import { fileEditTheme } from './fileEditTheme'
import { inlineDiagnostics } from './inlineDiagnostics/inlineDiagnostics'
import { definitionHover } from './definitionHover/definitionHover'
import {
  computeInlineChangeHunks,
  computeInlineChanges,
  hunkAtLine,
  inlineChanges,
  setInlineChanges,
  type InlineChangeHunk,
} from './inlineChanges/inlineChanges'
/**
 * Revealing an already-open file also activates its tab in the same beat, so
 * the editor can still be hidden (dockview overlays hide with visibility, not
 * layout) when focus is requested. A hidden editor ignores focus(), which
 * leaves the caret off the selected line; retry until the editor takes focus,
 * then scroll the revealed position into view.
 */
function focusEditor(view: EditorView, attempt = 0): void {
  if (!view.dom.isConnected) return
  view.focus()
  if (view.hasFocus) {
    view.dispatch({
      effects: EditorView.scrollIntoView(view.state.selection.main.head, {
        y: 'nearest',
      }),
    })
    return
  }
  if (attempt < 60) requestAnimationFrame(() => focusEditor(view, attempt + 1))
}

function revealLocation(props: {
  view: EditorView | null
  line?: number
  column?: number
}): void {
  if (!props.view || !props.line) return
  const lineNumber = Math.min(
    Math.max(1, Math.floor(props.line)),
    props.view.state.doc.lines,
  )
  const line = props.view.state.doc.line(lineNumber)
  const offset = Math.max(0, Math.min((props.column ?? 1) - 1, line.length))
  props.view.dispatch({
    selection: { anchor: line.from + offset },
    scrollIntoView: true,
  })
  focusEditor(props.view)
}

export function FileEdit(props: {
  path: string
  line?: number
  column?: number
  onDirtyChange: (dirty: boolean) => void
  /** Lets a host render its own Save action for this editor. */
  saveRef?: RefObject<(() => void) | null>
  onSaved?: () => void
}) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const saved = useRef('')
  const version = useRef('')
  const dirtyCallback = useRef(props.onDirtyChange)
  dirtyCallback.current = props.onDirtyChange
  const saveRef = useRef<() => void>(() => {})
  const definitionRequest = useRef(0)
  const [dirty, setDirty] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [diagnosticError, setDiagnosticError] = useState('')
  const [definitionStatus, setDefinitionStatus] = useState('')
  const [changePopup, setChangePopup] = useState<{
    hunk: InlineChangeHunk
    index: number
    top: number
  } | null>(null)
  const hunks = useRef<InlineChangeHunk[]>([])
  const popupRef = useRef<HTMLDivElement>(null)
  const openChangePopup = useRef<
    (props: { hunk: InlineChangeHunk; clientX: number; clientY: number }) => void
  >(() => {})
  openChangePopup.current = (props) => {
    const rect = host.current?.parentElement?.getBoundingClientRect()
    if (!rect) return
    const index = hunks.current.findIndex((hunk) => hunk.id === props.hunk.id)
    setChangePopup({
      hunk: props.hunk,
      index: index < 0 ? 0 : index,
      top: Math.max(8, Math.min(props.clientY - rect.top, rect.height - 160)),
    })
  }
  const savingRef = useRef(false)
  const saveQueued = useRef(false)
  const changeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const scheduleInlineChanges = () => {
    if (changeTimer.current) clearTimeout(changeTimer.current)
    changeTimer.current = setTimeout(() => {
      changeTimer.current = undefined
      const editor = view.current
      if (!editor) return
      const after = editor.state.sliceDoc()
      hunks.current = computeInlineChangeHunks({ before: saved.current, after })
      editor.dispatch({
        effects: setInlineChanges.of(
          computeInlineChanges({ before: saved.current, after }),
        ),
      })
    }, 180)
  }
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    hunks.current = []
    setChangePopup(null)
    void apiGet<{ text: string; version: string }>({
      path: `/api/project/file?path=${encodeURIComponent(props.path)}`,
    })
      .then((result) => {
        if (cancelled || !host.current) return
        saved.current = result.text
        version.current = result.version
        dirtyCallback.current(false)
        setError('')
        const editor = new EditorView({
          parent: host.current,
          state: EditorState.create({
            doc: result.text,
            extensions: [
              EditorState.lineSeparator.of(result.text.includes('\r\n') ? '\r\n' : '\n'),
              basicSetup,
              fileEditTheme,
              inlineChanges,
              ...definitionHover({
                resolve: async (lookup) => {
                  if (!/\.[cm]?[jt]sx?$/i.test(props.path)) return false
                  const workspaceId = getActiveWorkspaceId()
                  const result = await apiPost<{
                    definition: { path: string; line: number; column: number } | null
                  }>({
                    path: '/api/project/file-definition',
                    body: {
                      path: props.path,
                      text: lookup.text,
                      position: lookup.position,
                    },
                  })
                  return (
                    !cancelled &&
                    getActiveWorkspaceId() === workspaceId &&
                    Boolean(result.definition)
                  )
                },
              }).extensions,
              EditorView.domEventHandlers({
                mousedown(event, editor) {
                  if (event.button !== 0) return false
                  if (
                    event.altKey &&
                    !event.ctrlKey &&
                    !event.metaKey &&
                    !event.shiftKey
                  ) {
                    const target = event.target
                    if (!(target instanceof HTMLElement) || !target.closest('.cm-line'))
                      return false
                    const position = editor.posAtCoords({
                      x: event.clientX,
                      y: event.clientY,
                    })
                    if (position === null) return false
                    event.preventDefault()
                    const text = editor.state.sliceDoc()
                    const workspaceId = getActiveWorkspaceId()
                    const requestId = ++definitionRequest.current
                    setDefinitionStatus('Looking up definition…')
                    void apiPost<{
                      definition: { path: string; line: number; column: number } | null
                    }>({
                      path: '/api/project/file-definition',
                      body: { path: props.path, text, position },
                    })
                      .then((result) => {
                        if (
                          cancelled ||
                          definitionRequest.current !== requestId ||
                          editor.state.sliceDoc() !== text ||
                          getActiveWorkspaceId() !== workspaceId
                        )
                          return
                        if (!result.definition) {
                          setDefinitionStatus('')
                          return
                        }
                        setDefinitionStatus('')
                        window.dispatchEvent(
                          new CustomEvent('workspace-open-file', {
                            detail: result.definition,
                          }),
                        )
                      })
                      .catch(() => {
                        if (
                          !cancelled &&
                          definitionRequest.current === requestId &&
                          getActiveWorkspaceId() === workspaceId
                        )
                          setDefinitionStatus('Definition lookup is unavailable.')
                      })
                    return true
                  }
                  const target = event.target
                  if (!(target instanceof HTMLElement)) return false
                  const lineElement = target.closest('.cm-line')
                  if (!(lineElement instanceof HTMLElement)) return false
                  const rect = lineElement.getBoundingClientRect()
                  if (event.clientX - rect.left > 6) return false
                  const pos = editor.posAtDOM(lineElement, 0)
                  const line = editor.state.doc.lineAt(pos).number
                  const hunk = hunkAtLine({ hunks: hunks.current, line })
                  if (!hunk) return false
                  event.preventDefault()
                  openChangePopup.current({
                    hunk,
                    clientX: event.clientX,
                    clientY: event.clientY,
                  })
                  return true
                },
              }),
              ...fileEditLanguage({ path: props.path }).extensions,
              EditorView.lineWrapping,
              lintGutter(),
              inlineDiagnostics,
              keymap.of(lintKeymap),
              linter(
                async (editor) => {
                  const text = editor.state.sliceDoc()
                  try {
                    const result = await apiPost<{
                      diagnostics: {
                        from: number
                        to: number
                        severity: 'error' | 'warning'
                        message: string
                        source: string
                      }[]
                      unavailable: boolean
                    }>({
                      path: '/api/project/file-diagnostics',
                      body: { path: props.path, text },
                    })
                    if (!cancelled && editor.state.sliceDoc() === text)
                      setDiagnosticError(
                        result.unavailable ? 'Some diagnostics are unavailable.' : '',
                      )
                    return result.diagnostics.map((item) => ({
                      ...item,
                      from: Math.min(item.from, editor.state.doc.length),
                      to: Math.min(item.to, editor.state.doc.length),
                    }))
                  } catch {
                    if (!cancelled && editor.state.sliceDoc() === text)
                      setDiagnosticError('Diagnostics are unavailable.')
                    return []
                  }
                },
                { delay: 300 },
              ),
              keymap.of([
                {
                  key: 'Mod-s',
                  run: () => {
                    saveRef.current()
                    return true
                  },
                },
              ]),
              EditorView.updateListener.of((update) => {
                if (!update.docChanged) return
                setDefinitionStatus('')
                setChangePopup(null)
                const changed = update.state.sliceDoc() !== saved.current
                setDirty(changed)
                dirtyCallback.current(changed)
                scheduleInlineChanges()
              }),
            ],
          }),
        })
        view.current = editor
        revealLocation({ view: editor, line: props.line, column: props.column })
      })
      .catch((failure) => {
        if (!cancelled)
          setError(failure instanceof Error ? failure.message : String(failure))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
      if (changeTimer.current) {
        clearTimeout(changeTimer.current)
        changeTimer.current = undefined
      }
      view.current?.destroy()
      view.current = null
      dirtyCallback.current(false)
    }
  }, [props.path])
  useEffect(() => {
    const reloadFromDisk = (): void => {
      if (dirty || !view.current) return
      void apiGet<{ text: string; version: string }>({
        path: `/api/project/file?path=${encodeURIComponent(props.path)}`,
      })
        .then((result) => {
          const editor = view.current
          if (!editor || editor.state.sliceDoc() !== saved.current) return
          saved.current = result.text
          version.current = result.version
          editor.dispatch({
            changes: { from: 0, to: editor.state.doc.length, insert: result.text },
          })
          setDirty(false)
          dirtyCallback.current(false)
        })
        .catch(() => undefined)
    }
    const onConfigSaved = (event: Event): void => {
      const path = (event as CustomEvent<{ path?: string }>).detail?.path
      if (path === props.path) reloadFromDisk()
    }
    window.addEventListener('workspace-config-file-changed', onConfigSaved)
    return () => window.removeEventListener('workspace-config-file-changed', onConfigSaved)
  }, [dirty, props.path])
  useEffect(() => {
    revealLocation({ view: view.current, line: props.line, column: props.column })
  }, [props.column, props.line, props.path])
  useEffect(() => {
    const onReveal = (event: Event) => {
      const detail = (event as CustomEvent<unknown>).detail
      if (
        !detail ||
        typeof detail !== 'object' ||
        (detail as { path?: unknown }).path !== props.path
      )
        return
      const location = detail as { line?: unknown; column?: unknown }
      revealLocation({
        view: view.current,
        line: typeof location.line === 'number' ? location.line : undefined,
        column: typeof location.column === 'number' ? location.column : undefined,
      })
    }
    window.addEventListener('workspace-reveal-file', onReveal)
    return () => window.removeEventListener('workspace-reveal-file', onReveal)
  }, [props.path])

  useEffect(() => {
    if (!changePopup) return
    const onPointerDown = (event: PointerEvent): void => {
      if (popupRef.current?.contains(event.target as Node)) return
      setChangePopup(null)
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setChangePopup(null)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown, true)
    }
  }, [changePopup])

  const showChange = (index: number): void => {
    const editor = view.current
    const list = hunks.current
    if (!editor || list.length === 0) return
    const next = (index + list.length) % list.length
    const hunk = list[next]
    const line = editor.state.doc.line(Math.min(hunk.startLine, editor.state.doc.lines))
    editor.dispatch({
      effects: EditorView.scrollIntoView(line.from, { y: 'nearest' }),
    })
    requestAnimationFrame(() => {
      const rect = host.current?.parentElement?.getBoundingClientRect()
      const coords = editor.coordsAtPos(line.from)
      if (!rect) return
      setChangePopup({
        hunk,
        index: next,
        top: coords
          ? Math.max(8, Math.min(coords.top - rect.top - 24, rect.height - 160))
          : 8,
      })
    })
  }

  const revertChange = (): void => {
    const editor = view.current
    const hunk = changePopup?.hunk
    if (!editor || !hunk) return
    const line = editor.state.doc.line(Math.min(hunk.startLine, editor.state.doc.lines))
    const from = line.from
    const to = Math.min(from + hunk.after.length, editor.state.doc.length)
    if (editor.state.sliceDoc(from, to) !== hunk.after) {
      setChangePopup(null)
      return
    }
    editor.dispatch({
      changes: { from, to, insert: hunk.before },
      selection: { anchor: from + hunk.before.length },
    })
    setChangePopup(null)
    editor.focus()
  }

  const save = async (): Promise<void> => {
    if (!view.current) return
    if (savingRef.current) {
      saveQueued.current = true
      return
    }
    const editor = view.current
    savingRef.current = true
    const text = view.current.state.sliceDoc()
    try {
      const result = await apiPost<{ version: string; text: string }>({
        path: '/api/project/file',
        body: { path: props.path, text, version: version.current },
      })
      if (view.current !== editor) return
      saved.current = result.text
      version.current = result.version
      if (
        view.current &&
        view.current.state.sliceDoc() === text &&
        text !== result.text
      ) {
        const lines = result.text.split(/\r?\n/)
        const starts: number[] = []
        let offset = 0
        lines.forEach((line) => {
          starts.push(offset)
          offset += line.length + 1
        })
        const position = (value: number): number => {
          const line = editor.state.doc.lineAt(value)
          const index = Math.min(line.number - 1, lines.length - 1)
          return starts[index]! + Math.min(value - line.from, lines[index]!.length)
        }
        const selection = EditorSelection.create(
          editor.state.selection.ranges.map((range) =>
            EditorSelection.range(position(range.anchor), position(range.head)),
          ),
          editor.state.selection.mainIndex,
        )
        view.current.dispatch({
          changes: { from: 0, to: view.current.state.doc.length, insert: result.text },
          selection,
        })
      }
      const changed = view.current?.state.sliceDoc() !== result.text
      if (changeTimer.current) {
        clearTimeout(changeTimer.current)
        changeTimer.current = undefined
      }
      view.current?.dispatch({
        effects: setInlineChanges.of({ added: [], modified: [], deleted: [] }),
      })
      hunks.current = []
      setChangePopup(null)
      setDirty(changed)
      dirtyCallback.current(changed)
      if (view.current) forceLinting(view.current)
      setError('')
      props.onSaved?.()
    } catch (failure) {
      if (view.current === editor) {
        const message = failure instanceof Error ? failure.message : String(failure)
        // Syntax errors belong on the offending line; the formatter banner repeats
        // the same diagnostics at the top.
        if (message.startsWith('Formatting failed:')) setError('')
        else setError(message)
      }
    } finally {
      savingRef.current = false
      if (saveQueued.current && view.current === editor) {
        saveQueued.current = false
        saveRef.current()
      }
    }
  }
  saveRef.current = () => {
    void save()
  }
  useEffect(() => {
    const ref = props.saveRef
    if (!ref) return
    ref.current = () => saveRef.current()
    return () => {
      ref.current = null
    }
  }, [props.saveRef])
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (dirty) event.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  return (
    <div className='relative flex h-full min-h-0 flex-col bg-background'>
      <div className='flex h-8 shrink-0 items-center border-b border-border px-3'>
        <FileBreadcrumbs path={props.path} />
      </div>
      {loading ? (
        <p className='p-3 text-sm text-muted-foreground'>Loading file…</p>
      ) : null}
      {error ? (
        <p role='alert' className='px-3 py-2 text-sm text-destructive'>
          {error}
        </p>
      ) : null}
      {diagnosticError ? (
        <p role='status' className='px-3 py-2 text-xs text-muted-foreground'>
          {diagnosticError}
        </p>
      ) : null}
      {definitionStatus ? (
        <p role='status' className='px-3 py-2 text-xs text-muted-foreground'>
          {definitionStatus}
        </p>
      ) : null}
      <div ref={host} className='min-h-0 flex-1 overflow-hidden text-sm' />
      {changePopup ? (
        <div
          ref={popupRef}
          className='absolute left-2 z-50 w-[min(680px,calc(100%-1rem))] overflow-hidden rounded-lg border border-border bg-popover shadow-2xl'
          style={{ top: changePopup.top }}
        >
          <div className='flex flex-wrap items-center gap-2 border-b border-border/70 bg-muted/40 px-3 py-2 text-xs'>
            <span className='min-w-0 truncate font-mono font-medium'>
              {props.path.split('/').pop()}
            </span>
            <span className='text-muted-foreground'>Local Changes (Working Tree)</span>
            <span className='text-muted-foreground'>
              {changePopup.index + 1} of {hunks.current.length}{' '}
              {hunks.current.length === 1 ? 'change' : 'changes'}
            </span>
            <div className='ml-auto flex items-center gap-0.5'>
              <Button
                type='button'
                variant='ghost'
                size='icon-xs'
                aria-label='Previous change'
                title='Previous change'
                onClick={() => showChange(changePopup.index - 1)}
              >
                <ChevronUpIcon />
              </Button>
              <Button
                type='button'
                variant='ghost'
                size='icon-xs'
                aria-label='Next change'
                title='Next change'
                onClick={() => showChange(changePopup.index + 1)}
              >
                <ChevronDownIcon />
              </Button>
              <Button
                type='button'
                variant='ghost'
                size='icon-xs'
                aria-label='Revert change'
                title='Revert change'
                onClick={revertChange}
              >
                <Undo2Icon />
              </Button>
              <Button
                type='button'
                variant='ghost'
                size='icon-xs'
                aria-label='Close change preview'
                title='Close'
                onClick={() => setChangePopup(null)}
              >
                <XIcon />
              </Button>
            </div>
          </div>
          <div className='max-h-72 overflow-auto p-2 font-mono text-[11px] leading-relaxed'>
            {(changePopup.hunk.before
              ? changePopup.hunk.before.replace(/\n$/, '').split('\n')
              : []
            ).map((text, index) => (
              <div
                key={`before-${index}`}
                className='flex gap-2 rounded-sm bg-destructive/10 px-2 text-destructive'
              >
                <span className='w-8 shrink-0 text-right opacity-60'>
                  {changePopup.hunk.beforeStartLine + index}
                </span>
                <span className='w-3 shrink-0'>-</span>
                <span className='whitespace-pre-wrap'>{text || ' '}</span>
              </div>
            ))}
            {(changePopup.hunk.after
              ? changePopup.hunk.after.replace(/\n$/, '').split('\n')
              : []
            ).map((text, index) => (
              <div
                key={`after-${index}`}
                className='flex gap-2 rounded-sm bg-success/10 px-2 text-success'
              >
                <span className='w-8 shrink-0 text-right opacity-60'>
                  {changePopup.hunk.startLine + index}
                </span>
                <span className='w-3 shrink-0'>+</span>
                <span className='whitespace-pre-wrap'>{text || ' '}</span>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}
