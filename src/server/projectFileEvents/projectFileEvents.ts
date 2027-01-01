import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

import { projectDataDirectory } from '../../core/storage/projectDataDirectory/projectDataDirectory'
import { clearProjectConfigCache } from '../../core/repositories/projectConfig/projectConfig'
import { HANDOFF_CHANGE_SIGNAL_PATH } from '../../modules/handoffs/core/handoffChanges/handoffChanges'
import { announceHandoffChangeSignal } from '../../modules/handoffs/server/handoffChangeEvents/handoffChangeEvents'
import type { ApiBroadcastEvent } from '../api/routeContext/routeContext'
import { createProjectFileWatcher } from '../projectFileWatcher/projectFileWatcher'
import { MESSAGE_QUEUE_FILE } from '../agents/messageQueue/messageQueueStore/messageQueueStore'

const MESSAGE_QUEUE_PATH = `.agent-center/agent-runtime/${MESSAGE_QUEUE_FILE}`

/**
 * Sends files changed outside Agent Center to the open editors, the Files
 * tree and Source control as `project-files-changed`, a separate event type so
 * feature pages do not refetch on every file an agent writes. Conversation and
 * handoff changes get their own events.
 */
export function watchProjectFileEvents(props: {
  root: string
  broadcast: (event: ApiBroadcastEvent) => void
  activityChanged: (path: string) => void
}): { close: () => void } {
  const { root, broadcast } = props
  const onChange = (change: { paths: string[]; structural: boolean }): void => {
    // A queue change made by any build's server, a phone or the runtime
    // supervisor reaches every open view through this server's own clients.
    const conversationChanged = change.paths.some(
      (path) =>
        /^\.agent-center\/(conversations(?:\/[^/]+\.json)?|agent-types\.json)$/.test(
          path,
        ) ||
        /(?:^|\/)agent-types(?:\/[^/]+\.md)?$/.test(path) ||
        path === MESSAGE_QUEUE_PATH,
    )
    if (conversationChanged)
      broadcast({ type: 'agent-conversations-changed', at: new Date().toISOString() })
    if (change.paths.includes(HANDOFF_CHANGE_SIGNAL_PATH))
      void announceHandoffChangeSignal({ root, broadcast }).catch(() => undefined)
    const paths = change.paths.filter(
      (path) =>
        !/^\.agent-center\/(conversations(?:\/|$)|agent-types\.json$|handoffs\/|agent-runtime\/)/.test(
          path,
        ),
    )
    if (
      paths.some((path) => path.endsWith('agent-center.config.ts')) ||
      change.structural
    )
      clearProjectConfigCache({ root })
    if (paths.length === 0) return
    paths
      .filter(
        (path) =>
          !path.startsWith('.agent-center/') &&
          /(?:^|\/)content(?:\/|$)|(?:^|\/)agent-center\.config\.ts$/.test(path),
      )
      .forEach((path) => props.activityChanged(resolve(root, path)))
    broadcast({
      type: 'project-files-changed',
      paths,
      structural: change.structural,
      at: new Date().toISOString(),
    })
  }
  const project = createProjectFileWatcher({ root, onChange })
  const data = projectDataDirectory({ root })
  mkdirSync(data, { recursive: true, mode: 0o700 })
  const local = createProjectFileWatcher({
    root: data,
    prefix: '.agent-center',
    onChange,
  })
  return {
    close: () => {
      project.close()
      local.close()
    },
  }
}
