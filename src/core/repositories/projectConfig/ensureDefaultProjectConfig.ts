import { readProjectConfig, updateProjectConfig } from './projectConfig'

/** The settings a project starts with: the same ones Create project writes. */
const DEFAULT_PATCH = { features: { path: 'features' } } as const

/**
 * Gives a project without `agent-center.config.ts` the default one at its root,
 * so setup never has to ask about it. Never touches a project that already has
 * a config, valid or not: an invalid one is the person's to fix.
 */
export async function ensureDefaultProjectConfig(props: {
  root: string
}): Promise<{ created: boolean; file: string | null }> {
  const current = await readProjectConfig({ root: props.root, refresh: true })
  if (current.file || current.diagnostics.length > 0)
    return { created: false, file: current.file }
  const { file } = await updateProjectConfig({ root: props.root, patch: DEFAULT_PATCH })
  return { created: true, file }
}
