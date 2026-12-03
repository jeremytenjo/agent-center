export type GitObservation = {
  kind:
    | 'commit'
    | 'branch-created'
    | 'branch-updated'
    | 'branch-deleted'
    | 'head-changed'
    | 'head-observed'
    | 'worktree-created'
    | 'worktree-discovered'
    | 'worktree-removed'
    | 'merge'
    | 'fast-forward'
    | 'cherry-pick'
    | 'rebase'
    | 'revert'
    | 'tag-created'
    | 'ref-updated'
    | 'ref-discovered'
    | 'remote-ref-updated'
  source: 'ref-snapshot' | 'worktree-snapshot' | 'git-reflog'
  occurredAt: string
  ref?: string
  checkoutId?: string
  oid?: string
  previousOid?: string
  sourceRef?: string
  previousRef?: string
  sourceRevision?: string
  strategy?: 'merge-commit' | 'fast-forward' | 'cherry-pick' | 'rebase' | 'squash'
  operation?: string
  scope?: 'local' | 'remote-tracking'
}

export type GitCommit = {
  oid: string
  parents: string[]
  authoredAt: string
  committedAt: string
  subject: string
  message: string
  paths: string[]
  classification:
    | 'implementation'
    | 'content'
    | 'operational'
    | 'mixed'
    | 'empty'
    | 'unknown'
  complete: boolean
}

export type GitCorrelationConfidence =
  | 'explicit'
  | 'observed'
  | 'strongly-inferred'
  | 'suggested'
  | 'unresolved'
  | 'user-confirmed'
  | 'rejected'

export type GitCorrelationEvidence = {
  source:
    | 'git-commit'
    | 'git-reflog'
    | 'activity-event'
    | 'development-session'
    | 'feature-state'
    | 'merge-review'
    | 'user'
    | 'provider'
  reference: string
  detail?: string
  activity?: 'implementation' | 'review'
}

// Provider evidence can be represented without translating it into a local
// ref change, and without equating a provider review with human approval.
export type GitProviderEvidence = {
  provider: string
  externalId: string
  kind: 'pull-request' | 'review' | 'remote-integration' | 'release' | 'deployment'
  occurredAt: string
  repositoryId: string
  revisions: string[]
  targetRef?: string
  sourceUrl?: string
}

export const gitObjectId = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/

export const gitActivityPolicyId = 'git'
