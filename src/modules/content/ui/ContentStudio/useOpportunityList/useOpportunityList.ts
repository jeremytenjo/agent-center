import { useState } from 'react'
import useSWR from 'swr'
import type { Opportunity } from '../../../core/content/discoverContentOpportunities/opportunityStore/opportunityStore'
import { generationApi } from '../studioApi'

/** The opportunities page, the filters that choose it, and paging. */
export function useOpportunityList(props: {
  active: boolean
  projectId?: string
  featureId?: string
  conversationId?: string
}) {
  const [status, setStatus] = useState('all')
  const [format, setFormat] = useState('all')
  const [feature, setFeature] = useState('')
  const [since, setSince] = useState('')
  const [until, setUntil] = useState('')
  const [offset, setOffset] = useState(0)
  const projectId = props.projectId
  const date = (value: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)))
      return undefined
    return new Date(value + 'T00:00:00').toISOString()
  }
  const list = useSWR<{ opportunities: Opportunity[]; nextOffset?: number }>(
    props.active && projectId
      ? [
          'content-opportunities',
          projectId,
          props.featureId,
          props.conversationId,
          feature,
          status,
          format,
          since,
          until,
          offset,
        ]
      : null,
    () =>
      generationApi({
        body: {
          operation: 'opportunities',
          projectId,
          featureId: props.featureId ?? (feature.trim() || undefined),
          conversationId: props.conversationId,
          status: status === 'all' ? undefined : status,
          format: format === 'all' ? undefined : format,
          since: date(since),
          until: date(until),
          offset,
        },
      }),
    { refreshInterval: 30000 },
  )
  const rows = list.data?.opportunities ?? []
  const advancedCount = [feature.trim(), since, until].filter(Boolean).length
  const hasFilters = Boolean(advancedCount || status !== 'all' || format !== 'all')
  const clearFilters = () => {
    setStatus('all')
    setFormat('all')
    setFeature('')
    setSince('')
    setUntil('')
    setOffset(0)
  }
  return {
    status,
    setStatus,
    format,
    setFormat,
    feature,
    setFeature,
    since,
    setSince,
    until,
    setUntil,
    offset,
    setOffset,
    list,
    rows,
    advancedCount,
    hasFilters,
    clearFilters,
  }
}
