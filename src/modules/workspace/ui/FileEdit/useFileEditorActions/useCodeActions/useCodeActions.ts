import { useCallback, useEffect } from 'react'
import { forceLinting } from '@codemirror/lint'
import { apiPost } from '../../../../../../utils/api/api/api'
import {
  replaceDocumentPreservingSelection,
  type CodeAction,
} from '../../utils/editorDocument/editorDocument'
import type { FileEditProps } from '../../FileEdit'
import type { useFileEditor } from '../../useFileEditor/useFileEditor'
import { useDismissOnOutside } from '../../useDismissOnOutside/useDismissOnOutside'

/** Format, organize imports and quick fixes, run from the editor's command events. */
export function useCodeActions({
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
    codeActionRef,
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

  useDismissOnOutside({
    open: Boolean(codeActionMenu),
    ref: codeActionRef,
    close: () => setCodeActionMenu(null),
  })
  return { applyCodeAction }
}
