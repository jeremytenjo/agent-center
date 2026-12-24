import { useApiResource } from '../../../utils/api/useApiResource/useApiResource'
import type { AgentModelSettingsView } from '../../../schemas/agentModel.schema'
import type { AgentType } from '../../../schemas/agentType.schema'
import type { AgentTypeOrigins } from '../../../core/agents/agentTypes/agentTypes'
import { useProviderSource } from '../../AgentSettingsPage/ProviderSourceSettings/ProviderSourceSettings'

/** The agent types with their origins, and the model settings their defaults use. */
export function useAgentTypeResources() {
  const typesResource = useApiResource<{
    types: AgentType[]
    origins?: AgentTypeOrigins
  }>({
    path: '/api/agent-types?includeArchived=1',
    // Agent types are local state no file event reports; the page refreshes after its own edits.
    events: { types: [] },
    pollMs: 20_000,
  })
  const modelsResource = useApiResource<AgentModelSettingsView>({
    path: '/api/agent-models',
    // A provider can be connected from another panel.
    events: { types: [] },
    pollMs: 20_000,
  })
  return { typesResource, modelsResource }
}

/** Where each type comes from in a project, and whether its model default is overridden. */
export function useTypeFlags(props: { global: boolean; origins: AgentTypeOrigins }) {
  const { global, origins } = props
  const inherited = (type: AgentType): boolean =>
    !global && origins[type.id]?.origin === 'global'
  const overrides = (type: AgentType): boolean =>
    !global && Boolean(origins[type.id]?.overridesGlobal)
  const { data: providerSource } = useProviderSource()
  // A project on Agent Center or shared accounts inherits each type default it does not set.
  const overriddenDefault = (type: AgentType): boolean =>
    !global &&
    Boolean(providerSource) &&
    providerSource?.source.type !== 'own' &&
    (providerSource?.overriddenDefaults ?? []).includes(`typeDefaults:${type.id}`)
  return { inherited, overrides, overriddenDefault }
}
