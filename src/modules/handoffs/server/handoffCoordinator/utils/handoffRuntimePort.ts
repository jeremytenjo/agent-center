import type { ConversationHandoffMarker } from '../../../../../schemas/handoff.schema'

/**
 * What the coordinator needs from the runtime that owns conversations. The
 * runtime supervisor provides it, so handoff turns run through the same
 * runner, locks, journal, and recovery as every other conversation turn.
 */
export type HandoffRuntimePort = {
  /** Serializes with every other action on the conversation, including deletion. */
  withConversationLock: <T>(
    conversationId: string,
    action: () => Promise<T>,
  ) => Promise<T>
  inspect: (conversationId: string) => Promise<{
    busy: boolean
    ownershipUncertain: boolean
    runtimeError: string | null
    /** A provider question (never a permission) waiting for an answer, if any. */
    question: unknown
    /** A privileged permission request; only the user answers it. */
    approval?: unknown
    activities?: Record<string, unknown>[]
    model?: string
    runtime?: string | null
  }>
  /** Starts a turn with this message; the caller holds the conversation's lock. */
  send: (args: {
    conversationId: string
    message: string
    handoff: ConversationHandoffMarker
  }) => Promise<unknown>
  stop: (conversationId: string) => Promise<unknown>
  /** Checks whether the effective workspace for a conversation is busy with another active execution. */
  checkWorkspace?: (args: {
    conversationId?: string
    usesWorktree: boolean
    excludeHandoffId?: string
  }) => Promise<{ busy: boolean; reason?: string }>
  /**
   * Whether two conversations execute in the same effective workspace. When it
   * is absent the coordinator assumes they do not.
   */
  sharesWorkspace?: (args: {
    conversationId: string
    otherConversationId: string
  }) => Promise<boolean>
  /** Answers the exact pending provider question; throws when it no longer waits. */
  answerQuestion?: (args: {
    conversationId: string
    questionId: string
    answer: unknown
    handoff?: ConversationHandoffMarker
  }) => Promise<unknown>
}
