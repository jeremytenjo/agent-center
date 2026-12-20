import {
  hostCapabilityIds,
  type HostCapabilities,
  type HostCapability,
} from '../../../../schemas/hostCapabilities.schema'
import {
  isPersonalPhoneApiRequestAllowed,
  isPhoneApiRequestAllowed,
} from '../phoneApiAccess/phoneApiAccess'

type Probe = { method: 'GET' | 'POST' | 'DELETE'; pathname: string }

const conversation = '/api/agent-conversations/probe'
const feature = '/api/features/probe'

/**
 * Requests that stand for each capability. A capability is on when the
 * allowlist lets every one of its requests through, so the UI can never offer
 * more than the gateway forwards, and widening the allowlist (an approved
 * decision) turns the matching capability on without another list to edit.
 */
export const phoneCapabilityProbes: Record<HostCapability, Probe[]> = {
  'conversations.read': [
    { method: 'GET', pathname: '/api/agent-conversations' },
    { method: 'GET', pathname: conversation },
  ],
  'conversations.reply': [
    { method: 'POST', pathname: `${conversation}/messages` },
    { method: 'POST', pathname: `${conversation}/stop` },
  ],
  'conversations.start': [
    { method: 'GET', pathname: '/api/agent-types' },
    { method: 'POST', pathname: '/api/agent-conversations' },
  ],
  'conversations.rename': [{ method: 'POST', pathname: `${conversation}/title` }],
  'conversations.model': [{ method: 'POST', pathname: `${conversation}/model` }],
  'conversations.delete': [{ method: 'DELETE', pathname: conversation }],
  'features.read': [
    { method: 'GET', pathname: '/api/features' },
    { method: 'GET', pathname: `${feature}/tasks` },
  ],
  'features.detail': [{ method: 'GET', pathname: feature }],
  featureRuns: [{ method: 'GET', pathname: '/api/agents' }],
  'featureAgents.manage': [
    { method: 'POST', pathname: `${feature}/chat-agents/agent-probe/active` },
  ],
  'featureAgents.reply': [
    { method: 'POST', pathname: `${feature}/chat-agents/agent-probe/messages` },
  ],
  featureApprovals: [{ method: 'POST', pathname: `${feature}/approve` }],
  'hq.read': [
    { method: 'GET', pathname: '/api/hq/pages' },
    { method: 'GET', pathname: '/api/hq/page' },
  ],
  'hq.write': [{ method: 'POST', pathname: '/api/hq/page' }],
  'hq.manage': [
    { method: 'DELETE', pathname: '/api/hq/page' },
    { method: 'POST', pathname: '/api/hq/pages/order' },
    { method: 'POST', pathname: '/api/hq/page/image' },
  ],
  'hq.analytics': [{ method: 'GET', pathname: '/api/hq/analytics' }],
  'email.read': [
    { method: 'GET', pathname: '/api/email/accounts' },
    { method: 'GET', pathname: '/api/email/threads' },
  ],
  'email.write': [{ method: 'POST', pathname: '/api/email/send' }],
  'email.manage': [{ method: 'POST', pathname: '/api/email/accounts' }],
  'jobs.read': [{ method: 'GET', pathname: '/api/jobs' }],
  'jobs.run': [{ method: 'POST', pathname: '/api/jobs/probe/run' }],
  'jobs.manage': [
    { method: 'POST', pathname: '/api/jobs/new' },
    { method: 'POST', pathname: '/api/jobs/probe/add' },
    { method: 'DELETE', pathname: '/api/jobs/probe' },
  ],
  'files.read': [{ method: 'GET', pathname: '/api/project/files' }],
  'sourceControl.read': [{ method: 'GET', pathname: '/api/source-control/status' }],
  'projectConfig.read': [{ method: 'GET', pathname: '/api/project/config' }],
  providerAccounts: [{ method: 'GET', pathname: '/api/claude-account' }],
}

/** What a paired phone may do in a project and in the Personal Assistant. */
export function phoneCapabilities(): HostCapabilities {
  const granted = (check: (probe: Probe) => { allowed: boolean }) =>
    hostCapabilityIds.filter((id) =>
      phoneCapabilityProbes[id].every((probe) => check(probe).allowed),
    )
  return {
    project: granted(isPhoneApiRequestAllowed),
    personal: granted(isPersonalPhoneApiRequestAllowed),
  }
}
