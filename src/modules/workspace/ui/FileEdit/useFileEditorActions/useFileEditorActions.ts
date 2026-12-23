import { useCallback, useEffect } from 'react'
import { EditorView } from '@codemirror/view'
import { closeLintPanel, forceLinting, openLintPanel } from '@codemirror/lint'
import { apiGet, apiPost } from '../../../../../utils/api/api/api'
import { setInlineChanges } from '../inlineChanges/inlineChanges'
import {
  replaceDocumentPreservingSelection,
  revealLocation,
  type CodeAction,
} from '../utils/editorDocument/editorDocument'
import type { FileEditProps } from '../FileEdit'
import type { useFileEditor } from '../useFileEditor/useFileEditor'

export function useFileEditorActions({
  page: props,
  fileEditor,
}: {
  page: FileEditProps
  fileEditor: ReturnType<typeof useFileEditor>
}) {
  const {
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
  } = fileEditor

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
  return {
    reloadFromDisk,
    save,
    showLoadingSkeleton,
    toggleProblems,
    applyCodeAction,
    showChange,
    revertChange,
  }
}
