import { watch, type FSWatcher } from 'node:fs'
import { resolve } from 'node:path'
import { createAgentConversationSummaryReader } from '../../core/agents/agentConversations/agentConversations'
import type { ApiBroadcastEvent } from '../api/routeContext/routeContext'
import { MESSAGE_QUEUE_FILE } from '../agents/messageQueue/messageQueueStore/messageQueueStore'
import { createConversationRuntimeSupervisor } from '../agents/runtimeRecovery/supervisor'
import { createWorkspaceRoots } from '../workspaces/workspaceRoots'

type GlobalServices = {
  root: string
  workspaces: ReturnType<typeof createWorkspaceRoots>
  conversationRunner: ReturnType<typeof createConversationRuntimeSupervisor>
  conversationSummaries: ReturnType<typeof createAgentConversationSummaryReader>
  watcher: FSWatcher | null
}

/**
 * The Personal Assistant's services on the global settings root, created on
 * first use and recreated when that root changes. Its conversation and job
 * changes are broadcast like a project's.
 */
export function createGlobalServices(props: {
  broadcast: (event: ApiBroadcastEvent) => void
}) {
  let services: GlobalServices | null = null
  const watchGlobalState = (globalRoot: string): FSWatcher | null => {
    try {
      const watcher = watch(
        resolve(globalRoot, '.agent-center'),
        { recursive: true },
        (_event, filename) => {
          if (!filename) return
          const normalized = filename.replaceAll('\\', '/')
          if (
            normalized.startsWith('conversations/') ||
            // The Personal Assistant's message queue, shared by every build and device.
            normalized === `agent-runtime/${MESSAGE_QUEUE_FILE}`
          )
            props.broadcast({
              type: 'agent-conversations-changed',
              at: new Date().toISOString(),
            })
          else if (normalized === 'jobs.json' || normalized.startsWith('jobs/'))
            props.broadcast({ type: 'jobs-changed', at: new Date().toISOString() })
        },
      )
      watcher.on('error', () => undefined)
      return watcher
    } catch {
      return null
    }
  }
  return {
    resolve: (globalRoot: string): GlobalServices => {
      if (services && services.root === globalRoot) return services
      services?.watcher?.close()
      services?.conversationRunner.close()
      services = {
        root: globalRoot,
        workspaces: createWorkspaceRoots({ root: globalRoot }),
        conversationRunner: createConversationRuntimeSupervisor({ root: globalRoot }),
        conversationSummaries: createAgentConversationSummaryReader({ root: globalRoot }),
        watcher: watchGlobalState(globalRoot),
      }
      return services
    },
    closeWatcher: (): void => {
      services?.watcher?.close()
      if (services) services.watcher = null
    },
    close: (): void => {
      services?.conversationRunner.close()
    },
  }
}
