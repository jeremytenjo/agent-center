import type { HandoffRuntimePort } from './handoffRuntimePort'
import { createClarificationSteps } from './clarificationSteps'

/** What the coordinator's steps share: the repository, the runtime and in-memory run state. */
export type CoordinatorContext = {
  root: string
  runtime: HandoffRuntimePort
  stopRequested: Map<string, string>
  clarifications: ReturnType<typeof createClarificationSteps>
}
