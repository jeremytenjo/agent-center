import { z } from 'zod'

/**
 * Areas of the project and Personal Assistant APIs the UI may offer. The
 * desktop app has all of them; the web app (a paired phone through the phone
 * gateway) has the ones the gateway allowlist lets through.
 */
export const hostCapabilityIds = [
  'conversations.read',
  'conversations.reply',
  'conversations.start',
  'conversations.rename',
  'conversations.model',
  'conversations.delete',
  'features.read',
  'features.detail',
  'featureRuns',
  'featureAgents.reply',
  'featureAgents.manage',
  'featureApprovals',
  'hq.read',
  'hq.write',
  'hq.manage',
  'hq.analytics',
  'email.read',
  'email.write',
  'email.manage',
  'jobs.read',
  'jobs.run',
  'jobs.manage',
  'files.read',
  'sourceControl.read',
  'projectConfig.read',
  'providerAccounts',
] as const

export const hostCapabilitySchema = z.enum(hostCapabilityIds)
export type HostCapability = z.infer<typeof hostCapabilitySchema>

/** Capabilities per API scope: a project's API and the Personal Assistant's. */
export const hostCapabilitiesSchema = z
  .object({
    project: z.array(hostCapabilitySchema),
    personal: z.array(hostCapabilitySchema),
  })
  .strict()
export type HostCapabilities = z.infer<typeof hostCapabilitiesSchema>

export const allHostCapabilities: HostCapabilities = {
  project: [...hostCapabilityIds],
  personal: [...hostCapabilityIds],
}
