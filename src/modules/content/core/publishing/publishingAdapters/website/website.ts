import { join } from 'node:path'
import { readGit } from '../../../../../../core/activity/gitActivity/readGitRepository/readGitRepository'
import { readProjectConfig } from '../../../../../../core/repositories/projectConfig/projectConfig'
import type { PublishingAdapter } from '../publishingAdapters'

const workflows = {
  repository: 'Publish through the website’s existing repository ingestion workflow.',
  deployment:
    'Use the project’s authorized deployment workflow before recording publication.',
  cms: 'Publish through the project’s configured CMS workflow.',
  manual: 'Publish using the project’s existing website workflow.',
}

export const websiteAdapter: PublishingAdapter = {
  contractVersion: 1,
  version: 1,
  id: 'project-website',
  label: 'Project website',
  capabilities: ['markdown', 'articles', 'images', 'video', 'multiple-media', 'url'],
  async validate(props) {
    const root = props.project.repositoryRoot
    const markdown = join(props.source.path, 'index.md')
    const [config, status] = await Promise.all([
      readProjectConfig({ root }),
      readGit({
        root,
        args: ['status', '--porcelain=v1', '--untracked-files=all', '--', markdown],
      }).catch(() => undefined),
    ])
    const website = config.config.publishing?.website
    let stage = 'Git commit and push status could not be determined.'
    if (status?.stdout.trim())
      stage = 'The current Markdown is saved locally and has uncommitted changes.'
    else if (
      status &&
      (await readGit({
        root,
        args: ['ls-files', '--error-unmatch', '--', markdown],
      }).catch(() => undefined))
    ) {
      stage = 'The current Markdown is committed. Its upstream state is unknown.'
      const upstream = await readGit({
        root,
        args: ['rev-parse', '--verify', '@{upstream}'],
      }).catch(() => undefined)
      if (upstream) {
        const contents = await readGit({
          root,
          args: ['diff', '--name-only', '@{upstream}', 'HEAD', '--', markdown],
        }).catch(() => undefined)
        stage = contents?.stdout.trim()
          ? 'The committed Markdown differs from the last observed upstream.'
          : contents
            ? 'The committed Markdown matches the last observed upstream.'
            : stage
      }
    } else if (status)
      stage = 'The current Markdown is saved locally. Git does not track it.'
    return {
      errors: [],
      warnings: [
        stage,
        workflows[website?.workflow ?? 'manual'],
        'Check the deployed public page before recording its URL. Git status alone does not confirm deployment.',
      ],
      publicBaseUrl: website?.publicBaseUrl,
    }
  },
}
