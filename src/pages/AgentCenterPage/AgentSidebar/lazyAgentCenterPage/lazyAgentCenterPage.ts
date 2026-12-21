import { lazy } from 'react'

// A feature agent's chat brings the feature's source control and plan views;
// it loads when a feature agent opens, not with the conversation list.
export const AgentCenterPage = lazy(() =>
  import('../../AgentCenterPage').then((module) => ({ default: module.AgentCenterPage })),
)
