import { realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'

export const sandboxTempRoot = realpathSync(tmpdir())

export const agentRunId = (agentId: string): string => `agent:${agentId}`

/** The identity Browser panel tabs are scoped to for one feature agent. */
export const featureBrowserAgentId = (featureId: string, runId: string): string =>
  `feature:${featureId}:${runId}`
