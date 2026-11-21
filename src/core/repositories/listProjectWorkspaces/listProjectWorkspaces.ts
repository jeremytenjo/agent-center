import { execFile } from 'node:child_process'
import { realpath } from 'node:fs/promises'
import { basename, resolve } from 'node:path'
import { promisify } from 'node:util'

const git = promisify(execFile)

export async function listProjectWorkspaces(props: { root: string }) {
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
  const workspaces = await Promise.all(
    records.map(async (record) => {
      const fields = record.split('\0')
      const path = fields.find((field) => field.startsWith('worktree '))?.slice(9) ?? ''
      const branch = fields
        .find((field) => field.startsWith('branch '))
        ?.slice(7)
        .replace(/^refs\/heads\//, '')
      const head = fields.find((field) => field.startsWith('HEAD '))?.slice(5)
      const main = resolve(path) === root
      let lastModified: string | null = null
      if (head && !/^0+$/.test(head)) {
        try {
          lastModified =
            (
              await git('git', ['-C', props.root, 'show', '-s', '--format=%cI', head])
            ).stdout.trim() || null
        } catch {
          /* An unavailable commit has no date. */
        }
      }
      return {
        path,
        branch: branch ?? null,
        name: main ? 'Main' : (branch ?? basename(path)),
        main,
        lastModified,
      }
    }),
  )
  return { name: basename(resolve(props.root)), workspaces }
}
