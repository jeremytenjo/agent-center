/** The handoffs module's server layer: HTTP routes, the runtime coordinator, and agent tools. */
export { handoffRoutes, isTrustedHostRequest } from './handoffRoutes/handoffRoutes'
export { assertPersonAnswersHandoffRun } from './handoffRunGuard/handoffRunGuard'
export {
  createHandoffCoordinator,
  type HandoffCoordinator,
  type HandoffRuntimePort,
} from './handoffCoordinator/handoffCoordinator'
export {
  clearHandoffCredentials,
  configureHandoffCredentials,
  issueHandoffCredential,
  revokeHandoffCredentials,
  verifyHandoffCredential,
} from './handoffCredentials/handoffCredentials'
export {
  HANDOFF_MCP_SERVER_NAME,
  resolveHandoffCapability,
  type HandoffCapability,
} from './handoffCapability/handoffCapability'
export { createHandoffToolServer } from './handoffToolServer/handoffToolServer'
export { executeHandoffTool } from './handoffToolExecutor/handoffToolExecutor'
export {
  announceHandoffChangeSignal,
  announceHandoffChanges,
} from './handoffChangeEvents/handoffChangeEvents'
