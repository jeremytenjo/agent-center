import { spawnSync } from 'node:child_process'

import { isEditorialContentPath } from '../../content/isEditorialContentPath/isEditorialContentPath'
import type { FeatureDefinition } from '../../../schemas/feature.schema'

export type TaskScopeResult = {
  checked: boolean
  baseRevision?: string
  changedFiles: string[]
  outOfScopeFiles: string[]
}

function runGit(props: { root: string; args: string[] }): {
  ok: boolean
  stdout: string
} {
  const result = spawnSync('git', ['-C', props.root, ...props.args], { encoding: 'utf8' })
  return {
    ok: !result.error && result.status === 0,
    stdout: props.args.includes('-z') ? result.stdout : result.stdout.trim(),
  }
}

function normalizePath(value: string): string {
  return value.replaceAll('\\', '/').replace(/^\.\//, '')
}

export function inspectTaskScope(props: {
  root: string
  files: FeatureDefinition['tasks'][number]['files']
  baseRevision?: string
  claimChangedFiles?: string[]
  /**
   * The feature whose review evidence (`review/<featureId>/`) the workflow asks
   * agents to commit. Those logs are not implementation changes, so they never
   * count against a task's writable files.
   */
  featureId?: string
  featuresPath?: string
}): TaskScopeResult {
  const insideWorkTree = runGit({
    root: props.root,
    args: ['rev-parse', '--is-inside-work-tree'],
  })
  if (!insideWorkTree.ok || insideWorkTree.stdout !== 'true') {
    return { checked: false, changedFiles: [], outOfScopeFiles: [] }
  }

  const head = runGit({ root: props.root, args: ['rev-parse', 'HEAD'] })
  const baseRevision = props.baseRevision ?? (head.ok ? head.stdout : undefined)
  const baseline = new Set((props.claimChangedFiles ?? []).map(normalizePath))
  const changed = new Set<string>()

  if (baseRevision) {
    const diff = runGit({
      root: props.root,
      args: ['diff', '--name-only', '--no-renames', '-z', baseRevision, '--'],
    })
    if (diff.ok) {
      diff.stdout
        .split('\0')
        .map(normalizePath)
        .filter(Boolean)
        .forEach((file) => changed.add(file))
    }
  }
  const untracked = runGit({
    root: props.root,
    args: ['ls-files', '--others', '--exclude-standard', '-z'],
  })
  if (untracked.ok) {
    untracked.stdout
      .split('\0')
      .map(normalizePath)
      .filter(Boolean)
      .forEach((file) => changed.add(file))
  }

  const evidencePrefix = props.featureId ? `review/${props.featureId}/` : undefined
  const writable = new Set(
    props.files
      .filter((file) => file.operation !== 'reuse')
      .map((file) => normalizePath(file.path)),
  )
  const changedFiles = [...changed]
    .filter(
      (file) =>
        writable.has(file) ||
        !isEditorialContentPath({ path: file, featuresPath: props.featuresPath })
          .editorial,
    )
    .filter((file) => !file.includes('.agent-center/'))
    .filter((file) => !evidencePrefix || !file.startsWith(evidencePrefix))
    .filter((file) => !baseline.has(file))
    .sort()
  const outOfScopeFiles = changedFiles.filter((file) => !writable.has(file))

  return {
    checked: true,
    ...(baseRevision ? { baseRevision } : {}),
    changedFiles,
    outOfScopeFiles,
  }
}
