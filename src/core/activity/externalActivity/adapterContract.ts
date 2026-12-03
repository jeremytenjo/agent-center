import type { ActivityEventType } from '../../../schemas/activity.schema'

export type Detection = { id: string; installed: boolean; evidence?: string }
export type NativeIdentity = {
  id?: string
  cwd?: string
  startedAt?: string
  provider?: string
  model?: string
  client?: string
  excluded?: boolean
}
export type NativeRecord = {
  type: ActivityEventType
  at: string
  id?: string
  text?: string
  status?: string
  path?: string
}
export type ParsedNativeRecord = {
  identity?: NativeIdentity
  records?: NativeRecord[]
  truncated?: boolean
}
export type TranscriptSource = {
  directory: string
  depth: number
  match: (props: { relativePath: string }) => boolean
  compression?: 'zstd'
}
export type HookDelivery = {
  sessionId: string
  cwd: string
  path: string
  identity?: NativeIdentity
  outcome?: NativeRecord
  workspaces?: string[]
}
export type HookDefinition = {
  file: string
  events: string[]
  async?: boolean
  namespace?: string
  response?: string
  read: (props: { input: unknown }) => { delivery?: HookDelivery }
}
export type ExternalActivityAdapter = {
  version: 1
  id: string
  harness: string
  defaultProvider?: string
  internalRuntime?: string
  clients: { id: string; live: boolean; historical: boolean; limitation?: string }[]
  limitations?: string[]
  detect: () => { clients: Detection[] }
  transcripts?: TranscriptSource[]
  parse?: (props: { record: unknown }) => ParsedNativeRecord
  hook?: HookDefinition
  // Some formats have no workspace metadata. Associate via a validated hook
  // or an explicit session binding before reading those transcripts.
  requiresBinding?: boolean
  sourceSessionId?: (props: { path: string }) => { id?: string }
}
