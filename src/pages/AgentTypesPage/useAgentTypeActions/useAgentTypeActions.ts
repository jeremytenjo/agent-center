import { useState } from 'react'
import type { AgentType } from '../../../schemas/agentType.schema'
import { apiDelete, apiPost } from '../../../utils/api/api/api'

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : 'The action failed.'

/** The type editor and archive, reset and delete actions, with their pending and error state. */
export function useAgentTypeActions(props: { refresh: () => void }) {
  const [editorOpen, setEditorOpen] = useState(false)
  const [editing, setEditing] = useState<AgentType | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<AgentType | null>(null)
  const [pendingId, setPendingId] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const openNew = (): void => {
    setEditing(null)
    setActionError(null)
    setEditorOpen(true)
  }

  const openEdit = (type: AgentType): void => {
    setEditing(type)
    setActionError(null)
    setEditorOpen(true)
  }

  const toggleArchive = async (type: AgentType): Promise<void> => {
    setPendingId(type.id)
    setActionError(null)
    try {
      await apiPost({
        path: `/api/agent-types/${encodeURIComponent(type.id)}/archive`,
        body: { archived: !type.archivedAt },
      })
      props.refresh()
    } catch (error) {
      setActionError(messageOf(error))
    } finally {
      setPendingId(null)
    }
  }

  const remove = async (type: AgentType): Promise<void> => {
    setPendingId(type.id)
    setActionError(null)
    try {
      await apiDelete({
        path: `/api/agent-types/${encodeURIComponent(type.id)}`,
        body: {},
      })
      setDeleteTarget(null)
      props.refresh()
    } catch (error) {
      setActionError(messageOf(error))
      setDeleteTarget(null)
    } finally {
      setPendingId(null)
    }
  }

  return {
    editorOpen,
    setEditorOpen,
    editing,
    deleteTarget,
    setDeleteTarget,
    pendingId,
    actionError,
    setActionError,
    openNew,
    openEdit,
    toggleArchive,
    remove,
  }
}
