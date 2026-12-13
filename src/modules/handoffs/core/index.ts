/**
 * The handoffs module's public core API: Manager initiatives, their human
 * authorization, handoffs, revisions, execution attempts, deliveries,
 * implementation reports, and the read models the runtime coordinator uses.
 * Code outside `src/modules/handoffs` imports the module only through its
 * layer entry points. Nothing here starts an agent or merges anything: the
 * coordinator in the module's server layer drives the runtime.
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
  type HandoffDetails,
} from './handoffs/handoffs'
export {
  listHandoffReviews,
  readRunReview,
  reviewHandoff,
} from './handoffReviews/handoffReviews'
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
  assertOwnedByCaller,
  isManagerConversation,
  requireDestinationConversation,
  requireManagerConversation,
} from './handoffConversations/handoffConversations'
export {
  flagHandoffAttention,
  markHandoffClarification,
  markRunReportRequested,
  requestHandoffDispatch,
  type HandoffDispatchAck,
} from './handoffDispatch/handoffDispatch'
export {
  hasActiveHandoffRun,
  markRunPermission,
} from './handoffPermissions/handoffPermissions'
export {
  planHandoffAssignment,
  plannedConversationId,
  type HandoffAssignmentPlan,
} from './handoffAssignment/handoffAssignment'
export {
  getCallerAssignment,
  getRunReport,
  submitHandoffReport,
  type HandoffAssignmentView,
} from './handoffReports/handoffReports'
export {
  settleRemovedConversation,
  suspendManagerInitiatives,
} from './conversationRemoval/conversationRemoval'
export {
  hasHandoffAssignment,
  initiativeExecutable,
  instructionPurposes,
  listDeliveries,
  listManagerConversationIds,
  listManagerEvents,
  listQueuedHandoffs,
  listRuns,
  listUnroutedRuns,
  managerBoundPurposes,
  markDeliverySubmission,
  openHandoffStore,
  readInstructionDelivery,
  readRunContext,
  type HandoffRunContext,
  type QueuedHandoff,
} from './handoffWork/handoffWork'
export {
  buildInstructionMessage,
  buildOutcomeMessage,
  buildReportRequestMessage,
  noticeEventTypes,
  noticeText,
  type RuntimeEvidence,
} from './handoffMessages/handoffMessages'
export {
  handoffAttention,
  initiativeAttention,
  matchesHandoffFilter,
} from './handoffAttention/handoffAttention'
export { getHandoffOverview, readHandoffWaiting } from './handoffOverview/handoffOverview'
export { getHandoffView } from './handoffViews/handoffViews'
export {
  clearHandoffAttention,
  noteHandoffWaiting,
} from './handoffWaiting/handoffWaiting'
export {
  HANDOFF_CHANGE_SIGNAL_PATH,
  publishHandoffChanges,
  readHandoffChangeSignal,
  type HandoffChangeSignal,
} from './handoffChanges/handoffChanges'
export {
  purgeConversationRunSnapshots,
  readHandoffRunSnapshot,
  saveHandoffRunSnapshot,
  type HandoffRunSnapshot,
} from './handoffRunSnapshots/handoffRunSnapshots'
export {
  handoffTransitions,
  initiativeTransitions,
} from './handoffLifecycle/handoffLifecycle'
export {
  MAX_CLARIFICATIONS_PER_RUN,
  MAX_ESCALATIONS_PER_RUN,
  decideClarification,
  escalateClarification,
  parseRuntimeQuestion,
  requestHandoffClarification,
  respondToClarification,
  routeRuntimeQuestion,
  settleClarification,
} from './handoffClarifications/handoffClarifications'
export {
  getClarification,
  getClarificationForManager,
  listClarificationsForManager,
  listHandoffClarifications,
  listManagerDecisions,
  listOpenClarifications,
} from './handoffClarifications/clarificationQueries'
export {
  readOpenClarification,
  readStoredQuestion,
} from './handoffClarifications/clarificationRecords'
export {
  buildClarificationAnswerMessage,
  buildClarificationRequestMessage,
  clarificationRuntimeAnswer,
} from './handoffMessages/clarificationMessages'
