import { relative, sep } from 'node:path'

import { runGitOrThrow } from '../../git/runGit/runGit'
import { resolveFeatureDirectory } from '../../repositories/featureRepository/resolveFeatureDirectory/resolveFeatureDirectory'
import { resolveFeaturesRoot } from '../../repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'

export type FeatureHistoryCommit = {
  hash: string
  author: string
  committedAt: string
  subject: string
  body: string
  files: string[]
}

export type FeatureHistory = {
  featureId: string
  commits: FeatureHistoryCommit[]
  uncommitted: string[]
}

export async function readFeatureHistory(props: {
  root: string
  featureId: string
}): Promise<FeatureHistory> {
  const { featuresRoot } = await resolveFeaturesRoot({ root: props.root })
  const paths = await resolveFeatureDirectory({
    featuresRoot,
    featureId: props.featureId,
  })
  const featurePath = relative(props.root, paths.featureDirectory).split(sep).join('/')
  const pathspecs = [
    ':(literal)' + featurePath,
    ...['context', 'posts', 'changelog'].map(
      (directory) => ':(exclude,literal)' + featurePath + '/content/' + directory,
    ),
  ]

  const [log, status] = await Promise.all([
    runGitOrThrow({
      root: props.root,
      trim: false,
      maxBuffer: 10 * 1024 * 1024,
      args: [
        'log',
        '--name-only',
        '--format=%x1e%H%x1f%an%x1f%aI%x1f%s%x1f%b%x1f',
        '--',
        ...pathspecs,
      ],
    }).then((stdout) => ({ stdout })),
    runGitOrThrow({
      root: props.root,
      trim: false,
      maxBuffer: 1024 * 1024,
      args: ['status', '--short', '--', ...pathspecs],
    }).then((stdout) => ({ stdout })),
  ]).catch(() => [{ stdout: '' }, { stdout: '' }])

  const commits = log.stdout
    .split('\x1e')
    .map((record) => record.trim())
    .filter(Boolean)
    .map((record) => {
      const [
        hash = '',
        author = '',
        committedAt = '',
        subject = '',
        body = '',
        files = '',
      ] = record.split('\x1f')
      return {
        hash,
        author,
        committedAt,
        subject,
        body: body.trim(),
        files: files
          .split('\n')
          .map((file) => file.trim())
          .filter(Boolean),
      }
    })

  return {
    featureId: props.featureId,
    commits,
    uncommitted: status.stdout
      .split('\n')
      .map((line) => line.trimEnd())
      .filter(Boolean),
  }
}
