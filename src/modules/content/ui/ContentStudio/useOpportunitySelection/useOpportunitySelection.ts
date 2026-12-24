import { useState } from 'react'
import type { Opportunity } from '../../../core/content/discoverContentOpportunities/opportunityStore/opportunityStore'
import { generationApi } from '../studioApi'

/** The opportunity shown in detail, the stories picked for a combined draft, and status changes. */
export function useOpportunitySelection(props: {
  rows: Opportunity[]
  refresh: () => Promise<unknown>
}) {
  const { rows } = props
  const [selectedId, setSelectedId] = useState<string>()
  const [selecting, setSelecting] = useState(false)
  const [stories, setStories] = useState<{ projectId: string; ids: string[] }>()
  const [error, setError] = useState<unknown>()
  const [busy, setBusy] = useState(false)
  const item = rows.find((row) => row.id === selectedId) ?? rows[0]
  const changeStatus = async (next: string) => {
    if (!item) return
    setError(undefined)
    setBusy(true)
    try {
      await generationApi({
        body: {
          operation: 'opportunity.status',
          projectId: item.projectId,
          id: item.id,
          status: next,
        },
      })
      await props.refresh()
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }
  const toggleStory = (row: Opportunity) => {
    setStories((previous) => {
      if (previous?.ids.includes(row.id)) {
        const ids = previous.ids.filter((id) => id !== row.id)
        return ids.length ? { projectId: previous.projectId, ids } : undefined
      }
      if (previous && (previous.projectId !== row.projectId || previous.ids.length >= 8))
        return previous
      return { projectId: row.projectId, ids: [...(previous?.ids ?? []), row.id] }
    })
  }
  return {
    selectedId,
    setSelectedId,
    selecting,
    setSelecting,
    stories,
    setStories,
    error,
    busy,
    item,
    changeStatus,
    toggleStory,
  }
}
