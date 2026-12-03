import { isAbsolute, resolve } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import type {
  ActivityEventInput,
  PreservedActivityMessage,
} from '../../../../schemas/activity.schema'
import { normalizeActivityMessage } from '../../conversationContext/conversationContext'
import { activityKey, type ProjectLocation } from '../../projectActivity/projectActivity'
import type {
  ExternalActivityAdapter,
  NativeIdentity,
  NativeRecord,
} from '../adapterContract'
import type { ExternalPermission } from '../externalConfig/externalConfig'
import { withinDirectory } from '../externalProjects/externalProjects'

export function normalizeExternalRecords(props: {
  adapter: ExternalActivityAdapter
  identity: NativeIdentity & { id: string }
  checkout: ProjectLocation
  permission: ExternalPermission
  records: { record: NativeRecord; ordinal: number; identity: NativeIdentity }[]
  range?: { since?: string; until?: string }
}) {
  const source = `external:${props.adapter.id}`
  const conversationId = `external:${activityKey({ parts: [props.adapter.harness, props.identity.id] })}`
  const sessionId = conversationId
  const identity = {
    conversationId,
    nativeSessionId: props.identity.id,
    agentTypeId: 'external',
    featureId: props.permission.featureId,
    harness: props.adapter.harness,
    provider: props.identity.provider ?? props.adapter.defaultProvider,
    client: props.identity.client,
    model: props.identity.model,
    workspaceId: props.checkout.checkoutWitness,
  }
  const messages: PreservedActivityMessage[] = []
  const events: ActivityEventInput[] = []
  props.records.forEach(({ record, ordinal, identity: recordIdentity }) => {
    if (
      (props.range?.since && record.at < props.range.since) ||
      (props.range?.until && record.at >= props.range.until)
    )
      return
    const sourceId = activityKey({
      parts: [
        props.adapter.harness,
        props.identity.id,
        record.type,
        record.id ??
          activityKey({ parts: [record.at, record.text ?? '', record.path ?? ''] }),
      ],
    })
    const file =
      record.path &&
      withinDirectory({
        directory: props.checkout.root,
        path: isAbsolute(record.path)
          ? record.path
          : resolve(props.identity.cwd ?? props.checkout.root, record.path),
      }).relativePath
    if (record.path && (!file || file.length > 512)) return
    const role =
      record.type === 'user_message'
        ? 'user'
        : record.type === 'agent_response'
          ? 'agent'
          : undefined
    if (role) {
      if (!record.text) return
      const { message } = normalizeActivityMessage({
        conversationId,
        featureId: identity.featureId,
        source,
        sourceId,
        messageId: record.id ?? sourceId,
        occurredAt: record.at,
        ordinal,
        role,
        text: stripVTControlCharacters(record.text.slice(0, 42_000)),
        sessionId,
      })
      if (!message) return
      messages.push(message)
    }
    events.push({
      ...identity,
      provider: recordIdentity.provider ?? identity.provider,
      model: recordIdentity.model ?? identity.model,
      version: 1,
      type: record.type,
      source,
      sourceId,
      sessionId,
      occurredAt: record.at,
      reference: file
        ? { kind: 'workspace_file', id: file }
        : { kind: 'provider_item', id: record.id ?? sourceId },
      metadata: record.status ? { status: record.status } : undefined,
    })
  })
  return { identity, events, messages, sessionId, conversationId }
}
