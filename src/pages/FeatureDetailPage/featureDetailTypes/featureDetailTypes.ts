import type { FeatureDetailView } from '../../../core/presentation/buildFeatureViews/buildFeatureViews'

export type FeatureResponse = { feature: FeatureDetailView }

export type RemovalPreview = {
  revision: string
  branches: {
    name: string
    unmergedCommits: string[] | null
    changedFiles: string[] | null
  }[]
  worktrees: { path: string; branch: string | null; changes: string[] }[]
}

type AgentSummary = {
  id: string
  startedAt?: string
  threadId?: string
  worktreeBranch?: string
  lastActivityAt?: string
  lastAgentActivityAt?: string
}

export type FeatureAgentsResponse = { agents: AgentSummary[] }
