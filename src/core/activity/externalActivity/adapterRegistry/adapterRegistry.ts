import type { ExternalActivityAdapter } from '../adapterContract'
import { antigravityAdapter } from '../adapters/antigravity/antigravity'
import { claudeAdapter } from '../adapters/claude/claude'
import { codexAdapter } from '../adapters/codex/codex'
import { deepseekAdapter } from '../adapters/deepseek/deepseek'

export function createExternalAdapterRegistry(props: {
  adapters: readonly ExternalActivityAdapter[]
}) {
  const adapters = new Map<string, ExternalActivityAdapter>()
  props.adapters.forEach((adapter) => {
    if (
      adapter.version !== 1 ||
      !/^[a-z][a-z0-9-]{0,63}$/.test(adapter.id) ||
      adapters.has(adapter.id) ||
      Boolean(adapter.parse) !== Boolean(adapter.transcripts?.length) ||
      new Set(adapter.history?.map((source) => source.id)).size !==
        (adapter.history?.length ?? 0) ||
      adapter.history?.some(
        (source) =>
          !/^[a-z][a-z0-9-]{0,63}$/.test(source.id) ||
          !Number.isSafeInteger(source.version) ||
          source.version < 1,
      ) ||
      (adapter.hook && !adapter.parse) ||
      (adapter.requiresBinding && !adapter.parse)
    ) {
      throw new Error(`Invalid or duplicate external activity adapter: ${adapter.id}`)
    }
    adapters.set(adapter.id, adapter)
  })
  return { adapters }
}

export const externalAdapterRegistry = createExternalAdapterRegistry({
  adapters: [codexAdapter, claudeAdapter, antigravityAdapter, deepseekAdapter],
})

export function externalCapabilities(props: { adapter: ExternalActivityAdapter }) {
  const transcripts = props.adapter.transcripts ?? []
  const available = Boolean(transcripts.length || props.adapter.history?.length)
  return {
    capabilities: {
      installationDetection: true,
      lifecycleHooks: Boolean(props.adapter.hook),
      managedHooks: Boolean(props.adapter.hook) && process.platform !== 'win32',
      liveCapture: Boolean(props.adapter.hook),
      sourceKinds: [
        ...new Set(
          transcripts.map((item) => (item.compression ? 'compressed-jsonl' : 'jsonl')),
        ),
        ...new Set(props.adapter.history?.map((source) => source.kind)),
      ],
      sessionDiscovery: available,
      historicalImport: available,
      incrementalReading: available,
      conversationRetrieval: available,
      workspaceIdentification: available && !props.adapter.requiresBinding,
      explicitSessionBinding: Boolean(props.adapter.requiresBinding),
      sessionRecovery: available,
      artifacts: false,
      configuration: true,
      health: true,
    },
  }
}
