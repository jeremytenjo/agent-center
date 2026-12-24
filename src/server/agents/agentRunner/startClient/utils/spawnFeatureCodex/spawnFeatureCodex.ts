import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { join } from 'node:path'

import { prepareRuntimeCapabilities } from '../../../../agentCapabilities/runtimeCapabilityAdapters/runtimeCapabilityAdapters'
import { worktreeSandboxDirectories } from '../../../../../../core/agents/agentWorktrees/agentWorktrees'
import type { AgentModelConnection } from '../../../../../../core/agents/agentModelSettings/agentModelSettings'
import { resolveFeaturesRoot } from '../../../../../../core/repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import {
  featureBrowserAgentId,
  sandboxTempRoot,
} from '../../../utils/agentRunIds/agentRunIds'

/** Starts a feature agent's Codex app server with the feature's folders writable. */
export async function spawnFeatureCodex(props: {
  root: string
  featureId: string
  runId: string
  connection: AgentModelConnection
  cwd?: string
}): Promise<ChildProcessWithoutNullStreams> {
  const { root } = props
  // The canonical feature directory is outside the agent worktree. Grant it as
  // an additional writable root so plan edits work with the Codex runtime too.
  const { featuresRoot, featuresPath } = await resolveFeaturesRoot({ root })
  const featureDirectory = join(featuresRoot, props.featureId)
  const featurePath = `${featuresPath}/${props.featureId}`
  const sandboxDirectories = await worktreeSandboxDirectories({
    root,
    cwd: props.cwd ?? root,
  })
  const { launch: codexCapabilities } = await prepareRuntimeCapabilities({
    runtime: 'codex',
    browserAgentId: featureBrowserAgentId(props.featureId, props.runId),
  })
  return spawn(
    props.connection.command,
    [
      '--add-dir',
      featureDirectory,
      '--add-dir',
      sandboxTempRoot,
      ...sandboxDirectories.flatMap((directory) => ['--add-dir', directory]),
      'app-server',
      ...codexCapabilities.cliArgs,
      '--listen',
      'stdio://',
    ],
    {
      cwd: root,
      stdio: 'pipe',
      env: {
        ...props.connection.env,
        AC_ROOT: root,
        AC_FEATURE_ID: props.featureId,
        AC_FEATURES_PATH: featuresPath,
        AC_FEATURE_PATH: featurePath,
        AC_FEATURE_DIR: featureDirectory,
        AC_CLI: join(
          process.env.AGENT_CENTER_HOME ?? join(root, 'integrations', 'agent-center'),
          'scripts',
          'ac',
        ),
      },
    },
  )
}
