import { useEffect, useState } from 'react'
import useSWR from 'swr'
import { useApiResource } from '../../../hooks/useApiResource'
import { apiGet } from '../../../utils/api'
import { useStartImplementation } from '../useStartImplementation/useStartImplementation'
import {
  type RemovalPreview,
  type FeatureResponse,
  type FeatureAgentsResponse,
} from '../featureDetailTypes/featureDetailTypes'
import type { FeatureDetailPageProps } from '../FeatureDetailPage'

export function useFeatureDetail(props: FeatureDetailPageProps) {
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [removeOpen, setRemoveOpen] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [removeError, setRemoveError] = useState<string | null>(null)
  const {
    data: removalPreview,
    error: previewError,
    isLoading: previewLoading,
    isValidating: previewRefreshing,
    mutate: refreshRemoval,
  } = useSWR<RemovalPreview>(
    removeOpen
      ? `/api/features/${encodeURIComponent(props.featureId)}/removal-preview`
      : null,
    (path: string) => apiGet<RemovalPreview>({ path }),
    { revalidateOnMount: true, revalidateOnFocus: false },
  )
  const [renameOpen, setRenameOpen] = useState(false)
  const [renameValue, setRenameValue] = useState('')
  const [renameBusy, setRenameBusy] = useState(false)
  const [renameError, setRenameError] = useState<string | null>(null)
  const implementation = useStartImplementation({ featureId: props.featureId })
  const resource = useApiResource<FeatureResponse>({
    path: `/api/features/${encodeURIComponent(props.featureId)}`,
    refreshKey: props.refreshKey,
    events: {
      types: ['features-changed', 'project-file-changed'],
      featureId: props.featureId,
    },
  })
  const { data: agentsView, mutate: mutateAgents } = useSWR<FeatureAgentsResponse>(
    `/api/features/${encodeURIComponent(props.featureId)}/chat-agents`,
    (path: string) => apiGet<FeatureAgentsResponse>({ path }),
  )

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' })
  }, [props.featureId])

  useEffect(() => {
    if (resource.data?.feature.summary.status === 'draft' && props.tab === 'implement') {
      props.onTabChange('decisions')
    }
  }, [props, resource.data])
  return {
    resource,
    agentsView,
    removalPreview,
    setRemoving,
    setRemoveError,
    setRemoveOpen,
    refreshRemoval,
    setRenameValue,
    setRenameError,
    setRenameOpen,
    implementation,
    mutateAgents,
    settingsOpen,
    setSettingsOpen,
    renameOpen,
    renameValue,
    renameBusy,
    renameError,
    setRenameBusy,
    removeOpen,
    previewLoading,
    previewError,
    removeError,
    removing,
    previewRefreshing,
  }
}
