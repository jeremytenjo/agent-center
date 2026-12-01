import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import useSWR from 'swr'
import useSWRSubscription from 'swr/subscription'
import { ChevronDownIcon, ChevronUpIcon, Undo2Icon, XIcon } from 'lucide-react'
import { EditorView, keymap } from '@codemirror/view'
import { Compartment, EditorSelection, EditorState } from '@codemirror/state'
import { basicSetup } from 'codemirror'
import {
  closeLintPanel,
  forceLinting,
  lintGutter,
  lintKeymap,
  linter,
  openLintPanel,
} from '@codemirror/lint'
import { gotoLine } from '@codemirror/search'
import {
  PROJECT_FILE_CHANGES_KEY,
  projectFileSwrKey,
  sameProjectRelativePath,
  subscribeProjectFileChanges,
} from '../../lib/workspaceProjectFile/workspaceProjectFile'
import { apiGet, apiPost } from '../../utils/api'
import { getActiveWorkspaceId } from '../../lib/workspaceScope/workspaceScope'
import { Button } from '../ui/button'
import { Skeleton } from '../ui/skeleton'
import { FileBreadcrumbs } from './FileBreadcrumbs'
import { fileEditLanguage } from './fileEditLanguage'
import { fileEditTheme } from './fileEditTheme'
import { inlineDiagnostics } from './inlineDiagnostics/inlineDiagnostics'
import { definitionHover } from './definitionHover/definitionHover'
import { fileEditCompletions } from './fileEditCompletions/fileEditCompletions'
import {
  fileEditCommandKeymap,
  fileEditDefinitionClick,
  fileEditHover,
  fileEditSearchExtensions,
  fileEditSettingsExtensions,
  fileEditSignatureHelp,
} from './fileEditExtensions/fileEditExtensions'
import { FileEditStatusBar, type CursorStatus } from './FileEditStatusBar'
import { readFileEditSettings, type FileEditSettings } from './fileEditSettings'
import {
  computeInlineChangeHunks,
  computeInlineChanges,
  hunkAtLine,
  inlineChanges,
  setInlineChanges,
  type InlineChangeHunk,
} from './inlineChanges/inlineChanges'

type CodeAction = {
  title: string
  edits: { from: number; to: number; insert: string }[]
}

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

function replaceDocumentPreservingSelection(props: {
  editor: EditorView
  text: string
}): void {
  const scrollTop = props.editor.scrollDOM.scrollTop
  const scrollLeft = props.editor.scrollDOM.scrollLeft
  const lines = props.text.split(/\r?\n/)
  const starts: number[] = []
  let offset = 0
  lines.forEach((line) => {
    starts.push(offset)
    offset += line.length + 1
  })
  const mapPosition = (value: number): number => {
    const line = props.editor.state.doc.lineAt(value)
    const index = Math.min(line.number - 1, lines.length - 1)
    return starts[index]! + Math.min(value - line.from, lines[index]!.length)
  }
  const selection = EditorSelection.create(
    props.editor.state.selection.ranges.map((range) =>
      EditorSelection.range(mapPosition(range.anchor), mapPosition(range.head)),
    ),
    props.editor.state.selection.mainIndex,
  )
  props.editor.dispatch({
    changes: { from: 0, to: props.editor.state.doc.length, insert: props.text },
    selection,
  })
  requestAnimationFrame(() => {
    if (!props.editor.dom.isConnected) return
    props.editor.scrollDOM.scrollTop = scrollTop
    props.editor.scrollDOM.scrollLeft = scrollLeft
  })
}

function readCursorStatus(state: EditorState): CursorStatus {
  const main = state.selection.main
  const line = state.doc.lineAt(main.head)
  const selectedChars = state.selection.ranges.reduce(
    (sum, range) => sum + Math.abs(range.to - range.from),
    0,
  )
  return {
    line: line.number,
    column: main.head - line.from + 1,
    selectedChars,
    cursorCount: state.selection.ranges.length,
  }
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
  const initialLocation = useRef({ line: props.line, column: props.column })
  initialLocation.current = { line: props.line, column: props.column }
  const [dirty, setDirty] = useState(false)
  const dirtyRef = useRef(false)
  dirtyRef.current = dirty
  const [saving, setSaving] = useState(false)
  const [editorReady, setEditorReady] = useState(false)
  const [docRevision, setDocRevision] = useState(0)
  const [diskChanged, setDiskChanged] = useState(false)
  const [lineEnding, setLineEnding] = useState<'LF' | 'CRLF'>('LF')
  const [cursor, setCursor] = useState<CursorStatus>({
    line: 1,
    column: 1,
    selectedChars: 0,
    cursorCount: 1,
  })
  const [diagnosticCounts, setDiagnosticCounts] = useState({ errors: 0, warnings: 0 })
  const [problemsOpen, setProblemsOpen] = useState(false)
  const [codeActionMenu, setCodeActionMenu] = useState<{
    actions: CodeAction[]
    top: number
    left: number
    snapshotText: string
  } | null>(null)
  const codeActionRef = useRef<HTMLDivElement>(null)

  const fileKey = projectFileSwrKey(props.path)
  const {
    data: fileData,
    error: fileLoadError,
    isLoading: fileLoading,
    mutate: mutateFile,
  } = useSWR<{ text: string; version: string }>(
    fileKey,
    (path: string) => apiGet<{ text: string; version: string }>({ path }),
    { revalidateOnFocus: false, revalidateOnReconnect: false },
  )
  const { data: changedFiles } = useSWRSubscription(
    PROJECT_FILE_CHANGES_KEY,
    subscribeProjectFileChanges,
  )
  const [error, setError] = useState('')
  const [diagnosticError, setDiagnosticError] = useState('')
  const [definitionStatus, setDefinitionStatus] = useState('')
  const settingsCompartment = useRef(new Compartment())
  const [editorSettings] = useState<FileEditSettings>(() => readFileEditSettings())
  const settingsRef = useRef(editorSettings)
  settingsRef.current = editorSettings
  const tsEnabled = /\.[cm]?[jt]sx?$/i.test(props.path)
  const languageInfo = fileEditLanguage({ path: props.path })
  const openDefinition = useCallback(
    (location: { path: string; line: number; column?: number }) => {
      window.dispatchEvent(
        new CustomEvent('workspace-open-file', {
          detail: location,
        }),
      )
      window.dispatchEvent(new CustomEvent('workspace-show-panel', { detail: 'main' }))
    },
    [],
  )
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
  openChangePopup.current = (popupProps) => {
    const rect = host.current?.parentElement?.getBoundingClientRect()
    if (!rect) return
    const index = hunks.current.findIndex((hunk) => hunk.id === popupProps.hunk.id)
    setChangePopup({
      hunk: popupProps.hunk,
      index: index < 0 ? 0 : index,
      top: Math.max(8, Math.min(popupProps.clientY - rect.top, rect.height - 160)),
    })
  }
  const savingRef = useRef(false)
  const saveQueued = useRef(false)
  const changeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const applyFileFromServer = useCallback(
    (result: { text: string; version: string }, force = false): void => {
      const editor = view.current
      if (!editor) return
      if (!force && dirtyRef.current) {
        if (result.version !== version.current) setDiskChanged(true)
        return
      }
      if (result.version === version.current && result.text === editor.state.sliceDoc())
        return
      saved.current = result.text
      version.current = result.version
      setLineEnding(result.text.includes('\r\n') ? 'CRLF' : 'LF')
      replaceDocumentPreservingSelection({ editor, text: result.text })
      hunks.current = []
      editor.dispatch({
        effects: setInlineChanges.of({ added: [], modified: [], deleted: [] }),
      })
      setChangePopup(null)
      setDiskChanged(false)
      setDirty(false)
      dirtyCallback.current(false)
      setDocRevision((rev) => rev + 1)
    },
    [],
  )

  useEffect(() => {
    if (!changedFiles) return
    if (!changedFiles.paths.some((path) => sameProjectRelativePath(path, props.path)))
      return
    if (dirtyRef.current) {
      setDiskChanged(true)
      return
    }
    void mutateFile()
  }, [changedFiles, mutateFile, props.path])

  useEffect(() => {
    if (fileLoadError)
      setError(
        fileLoadError instanceof Error ? fileLoadError.message : String(fileLoadError),
      )
    else if (!fileLoading) setError('')
  }, [fileLoadError, fileLoading])

  const scheduleInlineChanges = useCallback(() => {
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
  }, [])

  // Tear down the editor only when switching files (not on line/column or SWR updates).
  useEffect(() => {
    return () => {
      if (changeTimer.current) {
        clearTimeout(changeTimer.current)
        changeTimer.current = undefined
      }
      view.current?.destroy()
      view.current = null
      setEditorReady(false)
      setDiskChanged(false)
      setCodeActionMenu(null)
      setDiagnosticCounts({ errors: 0, warnings: 0 })
      dirtyCallback.current(false)
    }
  }, [props.path])

  // Mount the EditorView once initial fileData arrives; subsequent fileData updates sync in place.
  useEffect(() => {
    if (!fileData || !host.current) return
    if (view.current) {
      applyFileFromServer(fileData)
      return
    }
    let cancelled = false
    hunks.current = []
    setChangePopup(null)
    setDiskChanged(false)
    const result = fileData
    saved.current = result.text
    version.current = result.version
    setLineEnding(result.text.includes('\r\n') ? 'CRLF' : 'LF')
    dirtyCallback.current(false)
    setError('')
    const currentSettings = settingsRef.current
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
              const lookupResult = await apiPost<{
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
                Boolean(lookupResult.definition)
              )
            },
          }).extensions,
          EditorView.domEventHandlers({
            mousedown(event, editorInstance) {
              if (event.button !== 0 || event.altKey || event.metaKey || event.ctrlKey)
                return false
              const target = event.target
              if (!(target instanceof HTMLElement)) return false
              const lineElement = target.closest('.cm-line')
              if (!(lineElement instanceof HTMLElement)) return false
              const rect = lineElement.getBoundingClientRect()
              if (event.clientX - rect.left > 6) return false
              const pos = editorInstance.posAtDOM(lineElement, 0)
              const line = editorInstance.state.doc.lineAt(pos).number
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
          fileEditCompletions({
            path: props.path,
            enabled: tsEnabled,
          }),
          fileEditSearchExtensions(),
          fileEditHover({ path: props.path, enabled: tsEnabled }),
          fileEditSignatureHelp({ path: props.path, enabled: tsEnabled }),
          fileEditCommandKeymap({
            path: props.path,
            enabled: tsEnabled,
            onNavigate: openDefinition,
            onStatus: setDefinitionStatus,
          }),
          fileEditDefinitionClick({
            path: props.path,
            enabled: tsEnabled,
            onNavigate: openDefinition,
            onStatus: setDefinitionStatus,
          }),
          settingsCompartment.current.of([
            ...fileEditSettingsExtensions(currentSettings),
          ]),
          lintGutter(),
          inlineDiagnostics,
          keymap.of(lintKeymap),
          linter(
            async (editorInstance) => {
              const text = editorInstance.state.sliceDoc()
              try {
                const diagResult = await apiPost<{
                  diagnostics: {
                    from: number
                    to: number
                    severity: 'error' | 'warning'
                    message: string
                    source: string
                  }[]
                  unavailable: boolean
                  unavailableSources?: string[]
                }>({
                  path: '/api/project/file-diagnostics',
                  body: { path: props.path, text },
                })
                if (!cancelled && editorInstance.state.sliceDoc() === text) {
                  if (diagResult.unavailable) {
                    const sources = diagResult.unavailableSources?.join(', ')
                    setDiagnosticError(
                      sources
                        ? `Diagnostics unavailable (${sources}).`
                        : 'Some diagnostics are unavailable.',
                    )
                  } else {
                    setDiagnosticError('')
                  }
                  const errors = diagResult.diagnostics.filter(
                    (item) => item.severity === 'error',
                  ).length
                  const warnings = diagResult.diagnostics.length - errors
                  setDiagnosticCounts({ errors, warnings })
                }
                return diagResult.diagnostics.map((item) => ({
                  ...item,
                  from: Math.min(item.from, editorInstance.state.doc.length),
                  to: Math.min(item.to, editorInstance.state.doc.length),
                }))
              } catch {
                if (!cancelled && editorInstance.state.sliceDoc() === text)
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
            if (update.selectionSet || update.docChanged)
              setCursor(readCursorStatus(update.state))
            if (!update.docChanged) return
            setDefinitionStatus('')
            setChangePopup(null)
            setCodeActionMenu(null)
            const changed = update.state.sliceDoc() !== saved.current
            setDirty(changed)
            dirtyCallback.current(changed)
            setDocRevision((rev) => rev + 1)
            scheduleInlineChanges()
          }),
        ],
      }),
    })
    view.current = editor
    setCursor(readCursorStatus(editor.state))
    setEditorReady(true)
    setDocRevision((rev) => rev + 1)
    revealLocation({
      view: editor,
      line: initialLocation.current.line,
      column: initialLocation.current.column,
    })
    return () => {
      cancelled = true
    }
  }, [
    applyFileFromServer,
    fileData,
    openDefinition,
    props.path,
    scheduleInlineChanges,
    tsEnabled,
  ])

  useEffect(() => {
    const editor = view.current
    if (!editor) return
    editor.dispatch({
      effects: settingsCompartment.current.reconfigure([
        ...fileEditSettingsExtensions(editorSettings),
      ]),
    })
  }, [editorSettings])

  const formatDocument = useCallback(async (): Promise<void> => {
    const editor = view.current
    if (!editor) return
    try {
      const text = editor.state.sliceDoc()
      const result = await apiPost<{ text: string }>({
        path: '/api/project/file-format',
        body: { path: props.path, text },
      })
      if (view.current !== editor || editor.state.sliceDoc() !== text) return
      if (result.text !== text)
        replaceDocumentPreservingSelection({ editor, text: result.text })
      setError('')
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    }
  }, [props.path])

  const organizeImports = useCallback(async (): Promise<void> => {
    const editor = view.current
    if (!editor || !tsEnabled) return
    try {
      const text = editor.state.sliceDoc()
      const result = await apiPost<{ text: string } | null>({
        path: '/api/project/file-organize-imports',
        body: { path: props.path, text },
      })
      if (!result || view.current !== editor || editor.state.sliceDoc() !== text) return
      if (result.text !== text)
        replaceDocumentPreservingSelection({ editor, text: result.text })
      forceLinting(editor)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    }
  }, [props.path, tsEnabled])

  const openQuickFix = useCallback(async (): Promise<void> => {
    const editor = view.current
    if (!editor || !tsEnabled) return
    const position = editor.state.selection.main.head
    const text = editor.state.sliceDoc()
    try {
      const actions = await apiPost<CodeAction[]>({
        path: '/api/project/file-code-actions',
        body: { path: props.path, text, position },
      })
      if (view.current !== editor || editor.state.sliceDoc() !== text) return
      if (!actions.length) {
        setDefinitionStatus('No quick fixes available at cursor.')
        return
      }
      const rect = host.current?.parentElement?.getBoundingClientRect()
      const coords = editor.coordsAtPos(position)
      const top =
        rect && coords
          ? Math.max(8, Math.min(coords.bottom - rect.top + 4, rect.height - 160))
          : 48
      const left =
        rect && coords
          ? Math.max(8, Math.min(coords.left - rect.left, rect.width - 300))
          : 16
      setCodeActionMenu({ actions, top, left, snapshotText: text })
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    }
  }, [props.path, tsEnabled])

  const applyCodeAction = (action: CodeAction): void => {
    const editor = view.current
    if (!editor || !codeActionMenu) return
    if (editor.state.sliceDoc() !== codeActionMenu.snapshotText) {
      setCodeActionMenu(null)
      return
    }
    const changes = [...action.edits]
      .sort((a, b) => b.from - a.from)
      .map((edit) => ({ from: edit.from, to: edit.to, insert: edit.insert }))
    editor.dispatch({ changes })
    forceLinting(editor)
    setCodeActionMenu(null)
    editor.focus()
  }

  useEffect(() => {
    const root = host.current
    if (!root) return
    const onFormat = (): void => void formatDocument()
    const onOrganize = (): void => void organizeImports()
    const onCodeActions = (): void => void openQuickFix()
    root.addEventListener('file-edit-format', onFormat)
    root.addEventListener('file-edit-organize-imports', onOrganize)
    root.addEventListener('file-edit-code-actions', onCodeActions)
    return () => {
      root.removeEventListener('file-edit-format', onFormat)
      root.removeEventListener('file-edit-organize-imports', onOrganize)
      root.removeEventListener('file-edit-code-actions', onCodeActions)
    }
  }, [formatDocument, openQuickFix, organizeImports])

  // Debounce auto-save: resets on every edit so it only saves 2s after typing pauses.
  useEffect(() => {
    if (!dirty || !editorSettings.autoSave || diskChanged) return
    const timer = setTimeout(() => saveRef.current(), 2000)
    return () => clearTimeout(timer)
  }, [dirty, diskChanged, docRevision, editorSettings.autoSave])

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

  useEffect(() => {
    if (!codeActionMenu) return
    const onPointerDown = (event: PointerEvent): void => {
      if (codeActionRef.current?.contains(event.target as Node)) return
      setCodeActionMenu(null)
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setCodeActionMenu(null)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown, true)
    }
  }, [codeActionMenu])

  const showChange = (index: number): void => {
    const editor = view.current
    const list = hunks.current
    if (!editor || list.length === 0) return
    const next = (index + list.length) % list.length
    const hunk = list[next]!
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

  const reloadFromDisk = async (): Promise<void> => {
    try {
      const fresh = await apiGet<{ text: string; version: string }>({ path: fileKey })
      applyFileFromServer(fresh, true)
      void mutateFile(fresh, { revalidate: false })
      setError('')
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    }
  }

  const save = async (options?: { forceOverwrite?: boolean }): Promise<void> => {
    if (!view.current) return
    if (savingRef.current) {
      saveQueued.current = true
      return
    }
    const editor = view.current
    savingRef.current = true
    setSaving(true)
    const text = editor.state.sliceDoc()
    try {
      let saveVersion = version.current
      if (options?.forceOverwrite) {
        const latest = await apiGet<{ text: string; version: string }>({ path: fileKey })
        saveVersion = latest.version
      }
      const result = await apiPost<{ version: string; text: string }>({
        path: '/api/project/file',
        body: { path: props.path, text, version: saveVersion },
      })
      if (view.current !== editor) return
      saved.current = result.text
      version.current = result.version
      if (
        view.current &&
        view.current.state.sliceDoc() === text &&
        text !== result.text
      ) {
        replaceDocumentPreservingSelection({ editor: view.current, text: result.text })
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
      setDiskChanged(false)
      setDirty(changed)
      dirtyCallback.current(changed)
      if (view.current) forceLinting(view.current)
      setError('')
      void mutateFile(
        { text: result.text, version: result.version },
        { revalidate: false },
      )
      props.onSaved?.()
    } catch (failure) {
      if (view.current === editor) {
        const message = failure instanceof Error ? failure.message : String(failure)
        if (/changed on disk/i.test(message)) {
          setDiskChanged(true)
          setError('')
        } else if (message.startsWith('Formatting failed:')) {
          // Syntax errors belong on the offending line; the formatter banner repeats
          // the same diagnostics at the top.
          setError('')
        } else {
          setError(message)
        }
      }
    } finally {
      savingRef.current = false
      setSaving(false)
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

  const toggleProblems = (): void => {
    const editor = view.current
    if (!editor) return
    if (problemsOpen) {
      closeLintPanel(editor)
      setProblemsOpen(false)
    } else {
      openLintPanel(editor)
      setProblemsOpen(true)
    }
  }

  const showLoadingSkeleton = fileLoading && !editorReady

  return (
    <div className='relative flex h-full min-h-0 flex-col bg-background'>
      <div className='flex h-8 shrink-0 items-center gap-2 border-b border-border px-3'>
        <FileBreadcrumbs path={props.path} />
      </div>
      {diskChanged ? (
        <div
          role='alert'
          className='flex flex-wrap items-center justify-between gap-2 border-b border-warning/30 bg-warning/10 px-3 py-1.5 text-xs text-warning'
        >
          <span>This file changed on disk while you have unsaved edits.</span>
          <div className='flex items-center gap-1.5'>
            <Button
              type='button'
              size='xs'
              variant='secondary'
              onClick={() => void reloadFromDisk()}
            >
              Reload from disk
            </Button>
            <Button
              type='button'
              size='xs'
              variant='destructive'
              disabled={saving}
              onClick={() => void save({ forceOverwrite: true })}
            >
              Overwrite disk
            </Button>
          </div>
        </div>
      ) : null}
      {error ? (
        <div
          role='alert'
          className='flex items-center justify-between gap-2 border-b border-destructive/30 bg-destructive/10 px-3 py-1.5 text-xs text-destructive'
        >
          <span>{error}</span>
          <Button
            type='button'
            size='icon-xs'
            variant='ghost'
            aria-label='Dismiss error'
            onClick={() => setError('')}
          >
            <XIcon className='size-3.5' />
          </Button>
        </div>
      ) : null}
      {diagnosticError ? (
        <div
          role='status'
          className='flex items-center justify-between gap-2 border-b border-border/60 bg-muted/30 px-3 py-1 text-xs text-muted-foreground'
        >
          <span>{diagnosticError}</span>
          <Button
            type='button'
            size='icon-xs'
            variant='ghost'
            aria-label='Dismiss diagnostics notice'
            onClick={() => setDiagnosticError('')}
          >
            <XIcon className='size-3' />
          </Button>
        </div>
      ) : null}
      {definitionStatus ? (
        <p role='status' className='px-3 py-1 text-xs text-muted-foreground'>
          {definitionStatus}
        </p>
      ) : null}
      {showLoadingSkeleton ? (
        <div className='flex flex-1 flex-col gap-2.5 p-4' aria-busy='true'>
          <Skeleton className='h-4 w-48' />
          <Skeleton className='h-4 w-80 max-w-full' />
          <Skeleton className='h-4 w-64 max-w-full' />
          <Skeleton className='h-4 w-96 max-w-full' />
          <Skeleton className='h-4 w-56 max-w-full' />
          <Skeleton className='h-4 w-72 max-w-full' />
        </div>
      ) : null}
      <div
        ref={host}
        className={
          showLoadingSkeleton ? 'hidden' : 'min-h-0 flex-1 overflow-hidden text-sm'
        }
      />
      <FileEditStatusBar
        cursor={cursor}
        errors={diagnosticCounts.errors}
        warnings={diagnosticCounts.warnings}
        tabSize={editorSettings.tabSize}
        lineEnding={lineEnding}
        languageLabel={languageInfo.label}
        dirty={dirty}
        saving={saving}
        onToggleProblems={toggleProblems}
        onGoToLine={() => {
          if (view.current) gotoLine(view.current)
        }}
      />
      {codeActionMenu ? (
        <div
          ref={codeActionRef}
          role='menu'
          className='absolute z-50 w-72 overflow-hidden rounded-lg border border-border bg-popover p-1 shadow-xl'
          style={{ top: codeActionMenu.top, left: codeActionMenu.left }}
        >
          <div className='px-2 py-1 text-[11px] font-medium text-muted-foreground'>
            Quick fixes
          </div>
          {codeActionMenu.actions.map((action, index) => (
            <button
              key={`${index}-${action.title}`}
              type='button'
              role='menuitem'
              className='flex w-full items-center rounded-sm px-2 py-1.5 text-left text-xs text-popover-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:outline-none'
              onClick={() => applyCodeAction(action)}
            >
              <span className='truncate'>{action.title}</span>
            </button>
          ))}
        </div>
      ) : null}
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
