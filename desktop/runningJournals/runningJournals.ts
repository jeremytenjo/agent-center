import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { projectDataDirectory } from '../../src/core/storage/projectDataDirectory/projectDataDirectory'

/** A run journal that is starting or running under a live owner process. */
export type RunningJournal = { featureId: string; agentId: string; startedAt: string }

const pidAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/**
 * Agent runs keep a journal under the project's `agent-runtime/` data folder;
 * a journal still starting or running with a live owner is a running agent.
 */
export function readRunningJournals(props: { root: string }): {
  journals: RunningJournal[]
} {
  const directory = path.join(projectDataDirectory({ root: props.root }), 'agent-runtime')
  let files: string[] = []
  try {
    files = readdirSync(directory).filter((file) => file.endsWith('.json'))
  } catch {
    return { journals: [] }
  }
  return {
    journals: files.flatMap((file) => {
      try {
        const journal = JSON.parse(readFileSync(path.join(directory, file), 'utf8')) as {
          status?: string
          ownerPid?: number
          featureId?: unknown
          agentId?: unknown
          startedAt?: unknown
        }
        const running =
          (journal.status === 'starting' || journal.status === 'running') &&
          Number.isInteger(journal.ownerPid) &&
          pidAlive(Number(journal.ownerPid))
        return running
          ? [
              {
                featureId: String(journal.featureId ?? ''),
                agentId: String(journal.agentId ?? ''),
                startedAt: String(journal.startedAt ?? ''),
              },
            ]
          : []
      } catch {
        /* An unreadable journal is not a running agent. */
        return []
      }
    }),
  }
}
