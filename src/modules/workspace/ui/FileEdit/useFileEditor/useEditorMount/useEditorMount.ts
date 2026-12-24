import { useEffect, type MutableRefObject, type RefObject } from 'react'
import { EditorView } from '@codemirror/view'
import { EditorState, type Compartment } from '@codemirror/state'
import type { FileEditSettings } from '../../fileEditSettings'
import { fileEditSettingsExtensions } from '../../fileEditExtensions/fileEditExtensions'
import {
  readCursorStatus,
  revealLocation,
} from '../../utils/editorDocument/editorDocument'
import { fileEditorExtensions } from '../../utils/fileEditorExtensions/fileEditorExtensions'
import type { useEditorStatus, useChangePopup } from '../useFileEditor'

type FileText = { text: string; version: string }

/** Creates the EditorView for a file, keeps it in sync, and tears it down on a file switch. */
export function useEditorMount(props: {
  path: string
  host: RefObject<HTMLDivElement | null>
  view: MutableRefObject<EditorView | null>
  fileData: FileText | undefined
  applyFileFromServer: (result: FileText, force?: boolean) => void
  saved: MutableRefObject<string>
  version: MutableRefObject<string>
  changeTimer: MutableRefObject<ReturnType<typeof setTimeout> | undefined>
  initialLocation: MutableRefObject<{ line?: number; column?: number }>
  settingsCompartment: MutableRefObject<Compartment>
  settingsRef: MutableRefObject<FileEditSettings>
  editorSettings: FileEditSettings
  saveRef: MutableRefObject<() => void>
  dirtyCallback: MutableRefObject<(dirty: boolean) => void>
  tsEnabled: boolean
  openDefinition: (location: { path: string; line: number; column?: number }) => void
  scheduleInlineChanges: () => void
  status: ReturnType<typeof useEditorStatus>
  popup: ReturnType<typeof useChangePopup>
}) {
  const { view, host, fileData, applyFileFromServer, saved, version, changeTimer } = props
  const { dirtyCallback, tsEnabled, openDefinition, scheduleInlineChanges } = props
  const { settingsCompartment, editorSettings } = props
  const { setEditorReady, setDiskChanged, setCodeActionMenu, setDiagnosticCounts } =
    props.status
  const { setLineEnding, setError, setDiagnosticError, setDefinitionStatus } =
    props.status
  const { setCursor, setDirty, setDocRevision } = props.status
  const { hunks, setChangePopup, openChangePopup } = props.popup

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
    const currentSettings = props.settingsRef.current
    const editor = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: result.text,
        extensions: fileEditorExtensions({
          path: props.path,
          text: result.text,
          tsEnabled,
          isCancelled: () => cancelled,
          hunks: () => hunks.current,
          onOpenChangePopup: (popup) => openChangePopup.current(popup),
          openDefinition,
          setDefinitionStatus,
          settingsCompartment: settingsCompartment.current,
          settings: currentSettings,
          setDiagnosticError,
          setDiagnosticCounts,
          save: () => props.saveRef.current(),
          onUpdate: (update) => {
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
          },
        }),
      }),
    })
    view.current = editor
    setCursor(readCursorStatus(editor.state))
    setEditorReady(true)
    setDocRevision((rev) => rev + 1)
    revealLocation({
      view: editor,
      line: props.initialLocation.current.line,
      column: props.initialLocation.current.column,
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
}
