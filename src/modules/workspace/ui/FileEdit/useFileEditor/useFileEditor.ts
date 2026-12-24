import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import useSWR from 'swr'
import useSWRSubscription from 'swr/subscription'
import type { EditorView } from '@codemirror/view'
import { Compartment } from '@codemirror/state'
import {
  PROJECT_FILE_CHANGES_KEY,
  projectFileSwrKey,
  sameProjectRelativePath,
  subscribeProjectFileChanges,
} from '../../../lib/workspaceProjectFile/workspaceProjectFile'
import { apiGet } from '../../../../../utils/api/api/api'
import { fileEditLanguage } from '../fileEditLanguage'
import { type CursorStatus } from '../FileEditStatusBar'
import { readFileEditSettings, type FileEditSettings } from '../fileEditSettings'
import {
  computeInlineChangeHunks,
  computeInlineChanges,
  setInlineChanges,
  type InlineChangeHunk,
} from '../inlineChanges/inlineChanges'
import {
  replaceDocumentPreservingSelection,
  type CodeAction,
} from '../utils/editorDocument/editorDocument'
import type { FileEditProps } from '../FileEdit'
import { useEditorMount } from './useEditorMount/useEditorMount'

/** The editor's status: dirty and saving state, cursor, diagnostics and menus. */
export function useEditorStatus() {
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
  const [error, setError] = useState('')
  const [diagnosticError, setDiagnosticError] = useState('')
  const [definitionStatus, setDefinitionStatus] = useState('')
  return {
    dirty,
    setDirty,
    dirtyRef,
    saving,
    setSaving,
    editorReady,
    setEditorReady,
    docRevision,
    setDocRevision,
    diskChanged,
    setDiskChanged,
    lineEnding,
    setLineEnding,
    cursor,
    setCursor,
    diagnosticCounts,
    setDiagnosticCounts,
    problemsOpen,
    setProblemsOpen,
    codeActionMenu,
    setCodeActionMenu,
    codeActionRef,
    error,
    setError,
    diagnosticError,
    setDiagnosticError,
    definitionStatus,
    setDefinitionStatus,
  }
}

/** The popup that shows a changed hunk next to the gutter marker that was clicked. */
export function useChangePopup(props: { host: RefObject<HTMLDivElement | null> }) {
  const { host } = props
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
  return { changePopup, setChangePopup, hunks, popupRef, openChangePopup }
}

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
  const status = useEditorStatus()
  const { dirtyRef, setDiskChanged, setLineEnding, setDirty, setDocRevision } = status
  const { setError } = status
  const popup = useChangePopup({ host })
  const { hunks, setChangePopup } = popup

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

  useEditorMount({
    path: props.path,
    host,
    view,
    fileData,
    applyFileFromServer,
    saved,
    version,
    changeTimer,
    initialLocation,
    settingsCompartment,
    settingsRef,
    editorSettings,
    saveRef,
    dirtyCallback,
    tsEnabled,
    openDefinition,
    scheduleInlineChanges,
    status,
    popup,
  })
  return {
    ...status,
    ...popup,
    view,
    tsEnabled,
    host,
    editorSettings,
    saveRef,
    fileKey,
    applyFileFromServer,
    mutateFile,
    savingRef,
    saveQueued,
    version,
    saved,
    changeTimer,
    dirtyCallback,
    fileLoading,
    languageInfo,
  }
}
