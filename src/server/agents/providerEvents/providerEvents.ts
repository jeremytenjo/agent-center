import { translateHarnessEvent } from './utils/translateHarnessEvent/translateHarnessEvent'
import { translateCodexEvent } from './utils/translateCodexEvent/translateCodexEvent'
import type { AgentModelConfig } from '../../../schemas/agentModel.schema'
import {
  type ProviderActivity,
  type ProviderEvent,
} from '../../../schemas/providerEvent.schema'

type Input = Record<string, any>

/** Translate only fields the provider actually emitted. Session and transport stay with the runner. */
export function translateProviderEvent(props: {
  provider: AgentModelConfig['runtime']
  input: Input
}): { events: ProviderEvent[] } {
  const input = props.input
  if (props.provider !== 'codex')
    return translateHarnessEvent({ provider: props.provider, input })
  return translateCodexEvent({ input })
}

/** Merge lifecycle updates by provider item id, retaining the initial tool details. */
export function applyProviderEvents(props: {
  activities: ProviderActivity[]
  events: ProviderEvent[]
}): { activities: ProviderActivity[] } {
  const activities = [...props.activities]
  props.events.forEach((event) => {
    // One plan per turn: each update replaces the last instead of stacking cards.
    if (event.kind === 'plan') {
      const index = activities.findIndex((item) => item.kind === 'plan')
      const plan = { ...event, id: 'plan' }
      if (index < 0) activities.push(plan)
      else activities[index] = plan
      return
    }
    if (event.kind === 'reasoning') {
      const nextId =
        activities.reduce(
          (max, item) =>
            item.kind === 'reasoning'
              ? Math.max(max, Number(item.id.slice('reasoning-'.length)) || 0)
              : max,
          0,
        ) + 1
      activities.push({ ...event, id: `reasoning-${nextId}` })
    }
    // Complete narration blocks (not streamed deltas) keep the human in the loop
    // while the agent works; tool output stays inside the activity group.
    if (event.kind === 'message' && event.mode === 'replace') {
      const text = event.text.trim()
      const previous = [...activities].reverse().find((item) => item.kind === 'update')
      if (!text || (previous?.kind === 'update' && previous.text === text)) return
      const nextId =
        activities.reduce(
          (max, item) =>
            item.kind === 'update'
              ? Math.max(max, Number(item.id.slice('update-'.length)) || 0)
              : max,
          0,
        ) + 1
      activities.push({ kind: 'update', id: `update-${nextId}`, text })
      return
    }
    if (event.kind !== 'activity') return
    const index = activities.findIndex(
      (item) => item.kind === 'activity' && item.id === event.id,
    )
    if (index < 0) activities.push(event)
    else
      activities[index] = {
        ...activities[index],
        ...Object.fromEntries(
          Object.entries(event).filter(([, value]) => value !== undefined),
        ),
      } as ProviderActivity
  })
  // The plan is pinned in the UI, so long turns never trim it away.
  const plan = activities.find((item) => item.kind === 'plan')
  const rest = activities.filter((item) => item !== plan)
  return {
    activities: plan ? [...rest.slice(-199), plan] : rest.slice(-200),
  }
}

export function providerActivityItems(props: { activities: ProviderActivity[] }): {
  items: any[]
} {
  return {
    items: props.activities.map((activity) =>
      activity.kind === 'update'
        ? { id: activity.id, type: 'agentUpdate', text: activity.text }
        : activity.kind === 'plan'
          ? { id: activity.id, type: 'agentPlan', plan: activity.items }
          : activity.kind === 'reasoning'
            ? {
                id: activity.id,
                type: 'reasoning',
                summary: activity.text,
                content: activity.text,
              }
            : { ...activity, id: `provider-${activity.id}`, type: activity.type },
    ),
  }
}

/**
 * Collects the assistant text already streamed during a turn before it failed,
 * collapsing cumulative chunks and skipping text that only repeats the error.
 */
export function partialResponseText(props: {
  activities: ProviderActivity[]
  text?: string
  error?: string
}): { text: string } {
  const errorText = props.error?.trim() ?? ''
  const parts: string[] = []
  const push = (raw: string | undefined): void => {
    const trimmed = raw?.trim() ?? ''
    if (!trimmed) return
    if (errorText && trimmed === errorText) return
    const previous = parts.at(-1)
    if (previous === trimmed) return
    if (previous && trimmed.startsWith(previous)) {
      parts[parts.length - 1] = trimmed
      return
    }
    parts.push(trimmed)
  }
  props.activities.forEach((activity) => {
    if (activity.kind === 'update') push(activity.text)
  })
  push(props.text)
  return { text: parts.join('\n\n') }
}

/**
 * Builds the messages to record when a turn ends in an error, preserving any
 * assistant response already streamed before the failure.
 */
export function failedTurnMessages<
  T extends { role: 'agent' | 'error'; text: string },
>(props: {
  activities: ProviderActivity[]
  text?: string
  error: string
  errorMessage: T
  /** Skip preserving partial text when the failure replaces the whole turn (e.g. setup sign-in). */
  omitPartial?: boolean
}): { messages: ({ role: 'agent'; text: string } | T)[] } {
  const partial = props.omitPartial
    ? ''
    : partialResponseText({
        activities: props.activities,
        text: props.text,
        error: props.error,
      }).text
  return {
    messages: [
      ...(partial ? [{ role: 'agent' as const, text: partial }] : []),
      props.errorMessage,
    ],
  }
}

/** Project supported Codex history items through the same event boundary as live updates. */
export function normalizeCodexHistory(props: { history: any }): { history: any } {
  if (!Array.isArray(props.history?.turns)) return { history: props.history }
  return {
    history: {
      ...props.history,
      turns: props.history.turns.map((turn: any) => ({
        ...turn,
        items: Array.isArray(turn.items)
          ? turn.items.map((item: any) => {
              const events = translateProviderEvent({
                provider: 'codex',
                input: { method: 'item/history', params: { item } },
              }).events
              const activity = providerActivityItems({
                activities: applyProviderEvents({ activities: [], events }).activities,
              }).items[0]
              return activity ? { ...item, ...activity, id: item.id } : item
            })
          : turn.items,
      })),
    },
  }
}
