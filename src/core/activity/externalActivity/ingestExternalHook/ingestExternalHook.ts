import { externalAdapterRegistry } from '../adapterRegistry/adapterRegistry'
import { collectExternalActivity } from '../collectExternalActivity/collectExternalActivity'
import { readExternalSettings, readExternalStdin } from '../externalConfig/externalConfig'

export async function ingestExternalHook(props: {
  id: string
  includeDiagnostics?: boolean
}) {
  const adapter = externalAdapterRegistry.adapters.get(props.id)
  if (!adapter?.hook)
    throw new Error('This integration does not accept lifecycle hook input.')
  const timer = setTimeout(() => process.stdin.destroy(), 1500)
  try {
    const { input } = await readExternalStdin()
    const { delivery } = adapter.hook.read({ input })
    if (!delivery) return { result: { state: 'unsupported-hook-event' } }
    const { settings } = await readExternalSettings()
    const result = await collectExternalActivity({
      adapter,
      settings,
      cwd: delivery.cwd,
      delivery,
      deadline: Date.now() + 2500,
      includeDiagnostics: props.includeDiagnostics,
    })
    if (result.failed)
      throw new Error(
        'External activity intake failed. Check ac activity external status and retry reconciliation.',
      )
    return { result }
  } finally {
    clearTimeout(timer)
  }
}
