import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { AgentModelSummary } from '../../../../../schemas/agentModel.schema'
import {
  groupAgentModels,
  resolveAgentModel,
} from '../../../core/agentModels/agentModels'

/** Moves the highlighted option by one, wrapping at either end. */
function stepIndex(props: { current: number; count: number; delta: 1 | -1 }): number {
  if (!props.count) return 0
  return (
    (Math.min(props.current, props.count - 1) + props.delta + props.count) % props.count
  )
}

/** The model picker's providers, search, highlighted option and selected effort. */
export function useModelPicker(props: {
  models: AgentModelSummary[]
  defaultModelId: string
  modelId: string | undefined
  providerDefaults?: Record<string, string>
  disabled?: boolean
  effort?: string
  onChange: (modelId: string) => void
}) {
  const enabled = useMemo(
    () => props.models.filter((model) => model.enabled),
    [props.models],
  )
  const groups = useMemo(
    () => groupAgentModels({ models: enabled, providerDefaults: props.providerDefaults }),
    [enabled, props.providerDefaults],
  )
  const selected = resolveAgentModel({
    models: enabled,
    defaultModelId: props.defaultModelId,
    id: props.modelId,
  })
  const selectedGroup =
    groups.find((group) => group.label === selected?.providerName) ?? groups[0]
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [provider, setProvider] = useState(selectedGroup?.label ?? '')
  const [activeIndex, setActiveIndex] = useState(0)
  const searchRef = useRef<HTMLInputElement>(null)
  const effortLevels = selected?.efforts?.length
    ? selected.efforts
    : ['low', 'medium', 'high']
  const selectedEffort =
    props.effort && effortLevels.includes(props.effort)
      ? props.effort
      : selected?.defaultEffort && effortLevels.includes(selected.defaultEffort)
        ? selected.defaultEffort
        : effortLevels[0]
  const listId = useId()

  const searching = query.trim().length > 0
  const activeProvider =
    groups.find((group) => group.label === provider) ?? selectedGroup ?? groups[0]
  const visibleModels = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const pool = needle
      ? groups.flatMap((group) => group.models)
      : (activeProvider?.models ?? [])
    if (!needle) return pool
    return pool.filter((model) =>
      [model.label, model.shortName, model.providerName, model.model]
        .join(' ')
        .toLowerCase()
        .includes(needle),
    )
  }, [activeProvider, groups, query])
  const activeModel = visibleModels[Math.min(activeIndex, visibleModels.length - 1)]
  const optionId = (model: AgentModelSummary): string => `${listId}-${model.id}`
  const activeOptionId = activeModel ? optionId(activeModel) : null

  useEffect(() => {
    if (!open || !activeOptionId) return
    document.getElementById(activeOptionId)?.scrollIntoView({ block: 'nearest' })
  }, [activeOptionId, open])

  const prepareOpen = (): void => {
    const group =
      groups.find((candidate) => candidate.label === selected?.providerName) ?? groups[0]
    const initial = group?.models ?? []
    setQuery('')
    setProvider(group?.label ?? '')
    setActiveIndex(
      Math.max(
        0,
        initial.findIndex((model) => model.id === selected?.id),
      ),
    )
  }
  const handleOpenChange = (next: boolean): void => {
    if (props.disabled) {
      setOpen(false)
      return
    }
    setOpen(next)
    if (next) prepareOpen()
  }
  const selectModel = (model: AgentModelSummary): void => {
    setOpen(false)
    props.onChange(model.id)
  }
  const chooseProvider = (label: string): void => {
    setProvider(label)
    setQuery('')
    setActiveIndex(0)
    window.requestAnimationFrame(() => searchRef.current?.focus())
  }
  const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      event.stopPropagation()
      setActiveIndex((current) =>
        stepIndex({ current, count: visibleModels.length, delta: 1 }),
      )
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      event.stopPropagation()
      setActiveIndex((current) =>
        stepIndex({ current, count: visibleModels.length, delta: -1 }),
      )
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      event.stopPropagation()
      if (activeModel) selectModel(activeModel)
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
    }
  }

  return {
    groups,
    selected,
    open,
    setOpen,
    query,
    setQuery,
    activeIndex,
    setActiveIndex,
    searchRef,
    effortLevels,
    selectedEffort,
    listId,
    searching,
    activeProvider,
    visibleModels,
    optionId,
    activeOptionId,
    handleOpenChange,
    selectModel,
    chooseProvider,
    handleSearchKeyDown,
  }
}
