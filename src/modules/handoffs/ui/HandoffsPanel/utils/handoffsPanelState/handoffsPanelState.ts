import { projectStorageKey } from '../../../../../../utils/project/projectStorage/projectStorage'
import type { HandoffsPanelTab } from '../../../../lib/handoffsPanel/handoffsPanel'
import {
  handoffFilterSchema,
  type HandoffFilter,
} from '../../../../../../schemas/handoffView.schema'

/**
 * The panel's own UI state, kept per project with the other workspace state
 * in browser storage. It holds selections and layout only, never handoff
 * lifecycle state; a restored selection is checked against the API before it
 * is shown.
 */
export type HandoffsPanelState = {
  /** Set only when the person picked a scope; otherwise the panel chooses. */
  scope: 'agent' | 'project' | null
  filter: HandoffFilter
  collapsedManagers: string[]
  collapsedInitiatives: string[]
  selectedHandoffId: string | null
  selectedRevision: number | null
  selectedRunId: string | null
  tab: HandoffsPanelTab
}

const KEY = 'agent-center-handoffs-panel-v1'

export const defaultHandoffsPanelState: HandoffsPanelState = {
  scope: null,
  filter: 'all',
  collapsedManagers: [],
  collapsedInitiatives: [],
  selectedHandoffId: null,
  selectedRevision: null,
  selectedRunId: null,
  tab: 'exchange',
}

const ids = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string').slice(0, 200)
    : []

export function loadHandoffsPanelState(): { state: HandoffsPanelState } {
  try {
    const raw = JSON.parse(
      window.localStorage.getItem(projectStorageKey({ key: KEY })) ?? 'null',
    ) as Record<string, unknown> | null
    if (!raw || typeof raw !== 'object') return { state: defaultHandoffsPanelState }
    const filter = handoffFilterSchema.safeParse(raw.filter)
    return {
      state: {
        scope: raw.scope === 'agent' || raw.scope === 'project' ? raw.scope : null,
        filter: filter.success ? filter.data : 'all',
        collapsedManagers: ids(raw.collapsedManagers),
        collapsedInitiatives: ids(raw.collapsedInitiatives),
        selectedHandoffId:
          typeof raw.selectedHandoffId === 'string' &&
          /^[0-9a-f-]{36}$/.test(raw.selectedHandoffId)
            ? raw.selectedHandoffId
            : null,
        selectedRevision:
          typeof raw.selectedRevision === 'number' &&
          Number.isInteger(raw.selectedRevision) &&
          raw.selectedRevision >= 1
            ? raw.selectedRevision
            : null,
        selectedRunId:
          typeof raw.selectedRunId === 'string' &&
          /^[0-9a-f-]{36}$/.test(raw.selectedRunId)
            ? raw.selectedRunId
            : null,
        tab:
          raw.tab === 'live' || raw.tab === 'artifacts' || raw.tab === 'exchange'
            ? raw.tab
            : 'exchange',
      },
    }
  } catch {
    return { state: defaultHandoffsPanelState }
  }
}

export function saveHandoffsPanelState(props: { state: HandoffsPanelState }): void {
  try {
    window.localStorage.setItem(
      projectStorageKey({ key: KEY }),
      JSON.stringify(props.state),
    )
  } catch {
    /* The state lasts for this session. */
  }
}
