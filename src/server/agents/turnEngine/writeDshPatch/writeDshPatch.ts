import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { prepareRuntimeCapabilities } from '../../agentCapabilities/runtimeCapabilityAdapters/runtimeCapabilityAdapters'
import type { AgentModelConfig } from '../../../../schemas/agentModel.schema'
import type { AgentMcpServerSpec } from '../../agentCapabilities/resolveAgentCapabilities/resolveAgentCapabilities'

/**
 * Writes the DeepSeek harness patch for one turn: the model and effort, the
 * Agent Center context plugin (`feature-context` for feature agents,
 * `agent-context` for conversations), and the browser capability lines.
 * The caller removes `directory` when the turn ends.
 */
export async function writeDshPatch(props: {
  root: string
  model: AgentModelConfig
  /** Already resolved against the model's efforts; omitted to use the model default. */
  effort?: string
  browserAgentId: string
  additionalServers?: AgentMcpServerSpec[]
  plugin: 'feature-context' | 'agent-context'
  directoryPrefix: string
}): Promise<{ directory: string; file: string }> {
  const directory = await mkdtemp(join(tmpdir(), props.directoryPrefix))
  const file = join(directory, 'model.yml')
  const bridgeUrl = pathToFileURL(
    join(
      props.root,
      'integrations',
      'agent-center',
      'dsh-plugins',
      props.plugin,
      'index.js',
    ),
  ).href
  const { launch } = await prepareRuntimeCapabilities({
    runtime: 'dsh',
    browserAgentId: props.browserAgentId,
    ...(props.additionalServers ? { additionalServers: props.additionalServers } : {}),
  })
  await writeFile(
    file,
    [
      '- id: agent-default-model',
      '  name: "@deepseek-ai/dsh-agent-default-model"',
      '  config:',
      '    provider: deepseek-official',
      `    model: ${JSON.stringify(props.model.model)}`,
      ...(props.effort ? [`    reasoningEffort: ${JSON.stringify(props.effort)}`] : []),
      '- insert:',
      `    - id: agent-center-${props.plugin}`,
      `      name: ${JSON.stringify(bridgeUrl)}`,
      ...launch.dshPatchLines,
      '',
    ].join('\n'),
    { mode: 0o600 },
  )
  return { directory, file }
}
