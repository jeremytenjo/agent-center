import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { promisify } from 'node:util'

import { resolveFeatureDirectory } from '../../repositories/featureRepository/resolveFeatureDirectory/resolveFeatureDirectory'
import { resolveFeaturesRoot } from '../../repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import { listProjectWorkspaces } from '../../repositories/listProjectWorkspaces/listProjectWorkspaces'
import { ERROR_CODES, FeatureManagerError } from '../../errors/FeatureManagerError'

const git = promisify(execFile)
const run = async (props: { root: string; args: string[] }) =>
  (
    await git('git', ['-C', props.root, ...props.args], { maxBuffer: 16 * 1024 * 1024 })
  ).stdout.trim()

export async function inspectFeatureRemoval(props: { root: string; featureId: string }) {
  const { featuresRoot } = await resolveFeaturesRoot({ root: props.root })
  await resolveFeatureDirectory({
    featuresRoot,
    featureId: props.featureId,
  })
  const isGit = await run({
    root: props.root,
    args: ['rev-parse', '--is-inside-work-tree'],
  }).catch(() => '')
  if (isGit !== 'true')
    return {
      branches: [],
      worktrees: [],
      revision: createHash('sha256').update(props.featureId).digest('hex'),
    }
  const prefix = `fm/${props.featureId}/`
  const refs = await run({
    root: props.root,
    args: [
      'for-each-ref',
      '--format=%(refname:short)%09%(objectname)',
      `refs/heads/${prefix}`,
    ],
  })
  const refRows = refs ? refs.split('\n').map((line) => line.split('\t')) : []
  const mainExists = await run({
    root: props.root,
    args: ['rev-parse', '--verify', 'refs/heads/main^{commit}'],
  }).then(
    () => true,
    () => false,
  )
  const branches = await Promise.all(
    refRows.map(async ([name, head]) => {
      const commits = mainExists
        ? await run({
            root: props.root,
            args: ['log', '--format=%h %s', `refs/heads/main..refs/heads/${name}`],
          })
        : null
      const files = mainExists
        ? await run({
            root: props.root,
            args: ['diff', '--name-status', `refs/heads/main...refs/heads/${name}`],
          })
        : null
      return {
        name,
        head,
        unmergedCommits: commits === null ? null : commits ? commits.split('\n') : [],
        changedFiles: files === null ? null : files ? files.split('\n') : [],
      }
    }),
  )
  const listed = await listProjectWorkspaces({ root: props.root })
  const managedRoot = resolve(
    props.root,
    '.feature-manager',
    'worktrees',
    props.featureId,
  )
  const worktrees = await Promise.all(
    listed.workspaces
      .filter((item) => {
        const rel = relative(managedRoot, resolve(item.path))
        return (
          item.branch?.startsWith(prefix) ||
          (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
        )
      })
      .map(async (item) => {
        if (item.main)
          throw new FeatureManagerError({
            code: ERROR_CODES.conflict,
            message:
              'The feature branch is checked out in the main project. Switch it to another branch before removing the feature.',
          })
        const status = await run({
          root: item.path,
          args: ['status', '--porcelain=v1', '--untracked-files=all'],
        })
        return {
          id: item.id,
          path: item.path,
          branch: item.branch,
          changes: status ? status.split('\n') : [],
        }
      }),
  )
  const revision = createHash('sha256')
    .update(JSON.stringify({ branches, worktrees }))
    .digest('hex')
  return { branches, worktrees, revision }
}
