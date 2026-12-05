import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { realpath } from 'node:fs/promises'
import { basename, resolve } from 'node:path'
import { promisify } from 'node:util'
import { discoverFeatures } from '../../features/discoverFeatures/discoverFeatures'

const git = promisify(execFile)

export type ProjectWorkspace = {
  /** Stable handle for the workspace across reloads; `main` is the checkout. */
  id: string
  path: string
  branch: string | null
  name: string
  main: boolean
  lastModified: string | null
}

/**
 * A path-derived id keeps the handle readable in URLs without letting branch
 * names with slashes confuse routing.
 */
export function projectWorkspaceId(props: { path: string; main: boolean }): string {
  if (props.main) return 'main'
  return `worktree-${createHash('sha1').update(props.path).digest('hex').slice(0, 12)}`
}

export async function listProjectWorkspaces(props: { root: string }): Promise<{
  name: string
  workspaces: ProjectWorkspace[]
}> {
  const { stdout } = await git('git', [
    '-C',
    props.root,
    'worktree',
    'list',
    '--porcelain',
    '-z',
  ])
  const root = await realpath(props.root)
  const records = stdout.split('\0\0').filter(Boolean)
  const featureBranches = records.some((record) =>
    record
      .split('\0')
      .some((field) => /^branch refs\/heads\/ac\/[a-z0-9-]+\/feature$/.test(field)),
  )
  const { features } = featureBranches
    ? await discoverFeatures({ root: props.root })
    : { features: [] }
  const commitDates = new Map<string, Promise<string | null>>()
  const workspaces = await Promise.all(
    records.map(async (record): Promise<ProjectWorkspace> => {
      const fields = record.split('\0')
      const path = fields.find((field) => field.startsWith('worktree '))?.slice(9) ?? ''
      const branch = fields
        .find((field) => field.startsWith('branch '))
        ?.slice(7)
        .replace(/^refs\/heads\//, '')
      const head = fields.find((field) => field.startsWith('HEAD '))?.slice(5)
      const main = resolve(path) === root
      const feature = features.find((item) => branch === `ac/${item.id}/feature`)
      let lastModified: string | null = null
      if (head && !/^0+$/.test(head)) {
        const date =
          commitDates.get(head) ??
          git('git', ['-C', props.root, 'show', '-s', '--format=%cI', head]).then(
            ({ stdout }) => stdout.trim() || null,
            () => null,
          )
        commitDates.set(head, date)
        lastModified = await date
      }
      return {
        id: projectWorkspaceId({ path, main }),
        path,
        branch: branch ?? null,
        name: main ? 'Main' : (feature?.title ?? branch ?? basename(path)),
        main,
        lastModified,
      }
    }),
  )
  return { name: basename(resolve(props.root)), workspaces }
}
