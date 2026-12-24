import { readActivityCheckpoint } from '../../../../activityStorage/activityStorage'
import {
  activityKey,
  type ActivityProject,
} from '../../../../projectActivity/projectActivity'
import type { HookDelivery } from '../../../adapterContract'
import { transcriptCursorSchema } from '../../../utils/readTranscript'
import { captureExternalBatch } from '../../../utils/externalCapture'
import type {
  Previous,
  TranscriptProps,
  TranscriptResult,
} from '../../collectExternalTranscript'
import { untouched } from '../../collectExternalTranscript'

export function readStoredCursor(props: {
  checkpoints?: Map<string, string>
  project?: ActivityProject
  delivery?: HookDelivery
  sourceKey: string
  processor: string
}): { cursor: string | undefined } {
  if (props.checkpoints) return { cursor: props.checkpoints.get(props.sourceKey) }
  if (!props.project) return { cursor: undefined }
  try {
    return {
      cursor: readActivityCheckpoint({
        project: props.project,
        sourceKey: props.sourceKey,
        processor: props.processor,
      }).cursor,
    }
  } catch (error) {
    // A hook delivery still captures through the spool when storage is busy.
    if (!props.delivery) throw error
    return { cursor: undefined }
  }
}

/** The result for a transcript that has not changed since its checkpoint, if it has not. */
export function cachedResult(props: {
  previous: Previous
  stamp: string
  root: string
  delivery?: HookDelivery
}): { result?: TranscriptResult } {
  const { previous } = props
  if (!previous || previous.stamp !== props.stamp) return {}
  if (previous.rejectedRoot === props.root && !props.delivery)
    return { result: { ...untouched, status: 'unresolved' } }
  if (!previous.rejectedRoot && !props.delivery?.outcome)
    return {
      result: {
        ...untouched,
        status: 'unchanged',
        incomplete: previous.truncated || Boolean(previous.partialTail),
      },
    }
  return {}
}

/**
 * Stores a rejected checkpoint: a file fingerprint and the authorized checkout
 * root. It contains no information extracted from the transcript.
 */
export function recordRejection(props: {
  transcript: TranscriptProps
  sourceKey: string
  processor: string
  stored?: string
  open: { stamp: string; fingerprint: string }
}): void {
  captureExternalBatch({
    destination: props.transcript.destination,
    project: props.transcript.project,
    batch: {
      events: [],
      origin: 'historical',
      checkpoint: {
        sourceKey: props.sourceKey,
        processor: props.processor,
        previousCursor: props.stored ?? null,
        cursor: JSON.stringify({
          stamp: props.open.stamp,
          fingerprint: props.open.fingerprint,
          marker: '',
          offset: 0,
          discarding: false,
          truncated: false,
          identity: {},
          rejectedRoot: props.transcript.checkout.root,
        }),
      },
    },
  })
}

/** The checkpoint key for a transcript, the session it is bound to, and its stored cursor. */
export function transcriptCheckpoint(props: {
  transcript: TranscriptProps
  openPath: string
}) {
  const { transcript } = props
  const nativePathId = transcript.adapter.sourceSessionId?.({ path: transcript.path }).id
  const bound = nativePathId
    ? transcript.preferences.sessions?.[activityKey({ parts: [nativePathId] })]
    : undefined
  const sourceKey = activityKey({
    parts: [
      transcript.checkout.checkoutWitness ?? '',
      props.openPath,
      transcript.range?.since ?? '',
      transcript.range?.until ?? '',
      bound?.cwd ?? '',
    ],
  })
  const processor = `external:${transcript.adapter.id}:v${transcript.adapter.version}`
  const { cursor: stored } = readStoredCursor({
    checkpoints: transcript.checkpoints,
    project: transcript.project,
    delivery: transcript.delivery,
    sourceKey,
    processor,
  })
  const parsed = stored ? transcriptCursorSchema.safeParse(JSON.parse(stored)) : undefined
  const previous = parsed?.success ? parsed.data : undefined
  return { nativePathId, bound, sourceKey, processor, stored, previous }
}
