/**
 * The handoffs module's public core API: Manager initiatives, their human
 * authorization, handoffs, revisions, execution attempts, and delivery
 * records. Code outside `src/modules/handoffs` imports the module only through
 * its layer entry points. Nothing here starts an agent, sends a message, or
 * merges anything; the runtime phases build on these operations.
 */
export {
  createInitiative,
  getInitiative,
  listInitiatives,
  listInitiativeHistory,
  requestInitiativeAuthorization,
  reviseInitiativeScope,
  type InitiativeDetails,
} from './initiatives/initiatives'
export {
  authorizeInitiative,
  cancelInitiative,
  closeInitiative,
  pauseInitiative,
  requestInitiativeDecision,
  resumeInitiative,
  revokeInitiativeAuthorization,
} from './initiativeAuthorization/initiativeAuthorization'
export {
  assignHandoffDestination,
  cancelHandoff,
  createHandoff,
  createHandoffRevision,
  getHandoff,
  listHandoffs,
  reviewHandoff,
  type HandoffDetails,
} from './handoffs/handoffs'
export {
  finishHandoffRun,
  releaseHandoffRun,
  reserveHandoffRun,
  startHandoffRun,
} from './handoffRuns/handoffRuns'
export {
  recordHandoffDelivery,
  recordHandoffDeliveryOutcome,
} from './handoffDeliveries/handoffDeliveries'
export {
  isManagerConversation,
  requireDestinationConversation,
  requireManagerConversation,
} from './handoffConversations/handoffConversations'
export {
  handoffTransitions,
  initiativeTransitions,
} from './handoffLifecycle/handoffLifecycle'
