import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

import { resolveFeaturesRoot } from '../../repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'

const run = promisify(execFile)

export async function readFeaturePlanDiff(props: {
  root: string
  featureId: string
  approvedAt?: string
}): Promise<{ baseCommit: string | null; diff: string }> {
  const { featuresPath } = await resolveFeaturesRoot({ root: props.root })
  const featurePath = `${featuresPath}/${props.featureId}`
  const exclude = `:(exclude)${featurePath}/.feature-manager/state.json`

  let baseCommit: string | null = null
  if (props.approvedAt) {
    const found = await run(
      'git',
      [
        '-C',
        props.root,
        'log',
        '-1',
        '--before',
        props.approvedAt,
        '--format=%H',
        '--',
        featurePath,
      ],
      { maxBuffer: 1024 * 1024 },
    ).catch(() => ({ stdout: '' }))
    baseCommit = found.stdout.trim() || null
  }

  const args = [
    '-C',
    props.root,
    'diff',
    ...(baseCommit ? [baseCommit] : []),
    '--',
    featurePath,
    exclude,
  ]
  const result = await run('git', args, { maxBuffer: 5 * 1024 * 1024 }).catch(() => ({
    stdout: '',
  }))

  return { baseCommit, diff: result.stdout }
}
