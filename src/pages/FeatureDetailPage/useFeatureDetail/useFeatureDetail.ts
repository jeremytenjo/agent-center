import { useEffect, useState } from 'react'
import useSWR from 'swr'
import { useApiResource } from '@agent-center/utils/api/useApiResource/useApiResource'
import { apiGet } from '@agent-center/utils/api/api/api'
import { useStartImplementation } from '../useStartImplementation/useStartImplementation'
import {
  type FeatureResponse,
  type FeatureAgentsResponse,
} from '../featureDetailTypes/featureDetailTypes'
import type { FeatureDetailPageProps } from '../FeatureDetailPage'

export function useFeatureDetail(props: FeatureDetailPageProps) {
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [removeOpen, setRemoveOpen] = useState(false)
  const [renameOpen, setRenameOpen] = useState(false)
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
    mutateAgents,
    implementation,
    settingsOpen,
    setSettingsOpen,
    removeOpen,
    setRemoveOpen,
    renameOpen,
    setRenameOpen,
  }
}
