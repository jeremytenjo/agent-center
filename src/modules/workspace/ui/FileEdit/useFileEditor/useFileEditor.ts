import { useCallback, useEffect, useRef, useState } from 'react'
import useSWR from 'swr'
import useSWRSubscription from 'swr/subscription'
import { EditorView, keymap } from '@codemirror/view'
import { Compartment, EditorState } from '@codemirror/state'
import { basicSetup } from 'codemirror'
import { lintGutter, lintKeymap, linter } from '@codemirror/lint'
import {
  PROJECT_FILE_CHANGES_KEY,
  projectFileSwrKey,
  sameProjectRelativePath,
  subscribeProjectFileChanges,
} from '../../../lib/workspaceProjectFile/workspaceProjectFile'
import { getActiveWorkspaceId } from '../../../lib/workspaceScope/workspaceScope'
import { apiGet, apiPost } from '../../../../../utils/api/api/api'
import { fileEditLanguage } from '../fileEditLanguage'
import { fileEditTheme } from '../fileEditTheme'
import { inlineDiagnostics } from '../inlineDiagnostics/inlineDiagnostics'
import { definitionHover } from '../definitionHover/definitionHover'
import { fileEditCompletions } from '../fileEditCompletions/fileEditCompletions'
import {
  fileEditCommandKeymap,
  fileEditDefinitionClick,
  fileEditHover,
  fileEditSearchExtensions,
  fileEditSettingsExtensions,
  fileEditSignatureHelp,
} from '../fileEditExtensions/fileEditExtensions'
import { type CursorStatus } from '../FileEditStatusBar'
import { readFileEditSettings, type FileEditSettings } from '../fileEditSettings'
import {
  computeInlineChangeHunks,
  computeInlineChanges,
  hunkAtLine,
  inlineChanges,
  setInlineChanges,
  type InlineChangeHunk,
} from '../inlineChanges/inlineChanges'
import {
  replaceDocumentPreservingSelection,
  readCursorStatus,
  revealLocation,
  type CodeAction,
} from '../utils/editorDocument/editorDocument'
import type { FileEditProps } from '../FileEdit'

export function useFileEditor(props: FileEditProps) {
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
  return {
    view,
    setError,
    tsEnabled,
    setDefinitionStatus,
    host,
    setCodeActionMenu,
    codeActionMenu,
    dirty,
    editorSettings,
    diskChanged,
    saveRef,
    docRevision,
    changePopup,
    popupRef,
    setChangePopup,
    codeActionRef,
    hunks,
    fileKey,
    applyFileFromServer,
    mutateFile,
    savingRef,
    saveQueued,
    setSaving,
    version,
    saved,
    changeTimer,
    setDiskChanged,
    setDirty,
    dirtyCallback,
    problemsOpen,
    setProblemsOpen,
    fileLoading,
    editorReady,
    saving,
    error,
    diagnosticError,
    setDiagnosticError,
    definitionStatus,
    cursor,
    diagnosticCounts,
    lineEnding,
    languageInfo,
  }
}
