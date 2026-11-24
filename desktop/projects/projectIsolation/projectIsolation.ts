import { createHash } from 'node:crypto'
import path from 'node:path'

export function projectIsolation(props: { userData: string; project: string }): {
  previewPartition: string
  historyFile: string
} {
  const id = createHash('sha256')
    .update(props.project || 'home')
    .digest('hex')
  return {
    previewPartition: `persist:agent-center-preview-${id}`,
    historyFile: path.join(props.userData, 'browser-history', `${id}.json`),
  }
}

export function createProjectSwitchQueue(): {
  enqueue: (operation: () => Promise<void>) => Promise<void>
} {
  let previous: Promise<void> = Promise.resolve()
  return {
    enqueue: (operation) => {
      const next = previous.catch(() => undefined).then(operation)
      previous = next
      return next
    },
  }
}
