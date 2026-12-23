import { realpath } from 'node:fs/promises'
import { isAbsolute, resolve } from 'node:path'
import { stageActivity } from '../../activitySpool/activitySpool'
import { commitActivityCapture } from '../../activitySpool/drainActivitySpool/drainActivitySpool'
import { type ActivityBatch } from '../../activitySpool/spoolStore/spoolStore'
import type {
  ActivityProject,
  ProjectLocation,
} from '../../projectActivity/projectActivity'
import {
  findExternalCheckout,
  withinDirectory,
} from '../externalProjects/externalProjects'

export function captureExternalBatch(props: {
  destination: ProjectLocation
  batch: ActivityBatch
  project?: ActivityProject
}) {
  try {
    if (
      commitActivityCapture({ location: props.destination, batch: props.batch }).captured
    )
      return { pending: false }
  } catch {
    // The existing independent spool protects capture when the primary is busy or unavailable.
  }
  const staged = stageActivity({
    location: props.destination,
    batch: props.batch,
    projectId: props.project?.projectId,
  })
  if (!staged.staged && !staged.ignored)
    throw new Error(
      'Activity intake is unavailable or full. Check ac activity status and retry reconciliation.',
    )
  return { pending: Boolean(staged.staged) }
}

export async function permitExternalCwd(props: {
  cwd: string
  checkout: ProjectLocation
  checkoutCache: Map<string, Promise<Awaited<ReturnType<typeof findExternalCheckout>>>>
  gitCheckout: boolean
  priorCheckoutRoot?: string
}) {
  if (!isAbsolute(props.cwd) || props.cwd.length > 4096) return { permitted: false }
  const current = await realpath(props.cwd).catch(() => undefined)
  const rebased =
    !current &&
    props.priorCheckoutRoot &&
    withinDirectory({ directory: props.priorCheckoutRoot, path: props.cwd }).relativePath
  const canonical =
    current ??
    (rebased === undefined || rebased === false
      ? undefined
      : await realpath(resolve(props.checkout.root, rebased || '.')).catch(
          () => undefined,
        ))
  if (
    !canonical ||
    withinDirectory({ directory: props.checkout.root, path: canonical }).relativePath ===
      undefined
  ) {
    return { permitted: false }
  }
  let lookup = props.checkoutCache.get(canonical)
  if (!lookup) {
    lookup = findExternalCheckout({
      cwd: canonical,
      explicit: canonical === props.checkout.root,
    })
    if (props.checkoutCache.size < 256) props.checkoutCache.set(canonical, lookup)
  }
  const { location, notRepository } = await lookup
  return {
    permitted: location
      ? location.checkoutWitness === props.checkout.checkoutWitness
      : !props.gitCheckout && notRepository === true,
  }
}
