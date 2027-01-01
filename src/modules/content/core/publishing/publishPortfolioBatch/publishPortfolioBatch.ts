import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { ActivityProject } from '../../../../../core/activity/projectActivity/projectActivity'
import { runGitOrThrow } from '../../../../../core/git/runGit/runGit'
import { loadContent, mutateContent } from '../../content/contentIndex/contentIndex'
import { PORTFOLIO_DESTINATION, type PortfolioSite } from '../portfolioSite/portfolioSite'
import { sameSend } from '../postSchedule/postSchedule'
import { syncEditorialStatus } from '../syncEditorialStatus/syncEditorialStatus'
import { preparePortfolioPost } from './utils/preparePortfolioPost/preparePortfolioPost'

const execFileAsync = promisify(execFile)

export type PortfolioBatchPost = {
  itemId: string
  contentId: string
  scheduledAt: string
  accountId: string
}

export type PortfolioBatchResult = {
  published: {
    itemId: string
    contentId: string
    url: string
    videoUrl?: string
  }[]
  commitSha?: string
}

/**
 * Publishes all due portfolio posts for one repository in a single git commit,
 * single validation run, and single push. Deploy verification runs
 * asynchronously afterward so it never blocks other posts or platforms.
 */
export async function publishPortfolioBatch(props: {
  project: ActivityProject
  site: PortfolioSite
  posts: PortfolioBatchPost[]
  now?: Date
  skipPush?: boolean
}): Promise<PortfolioBatchResult> {
  const { project, site, posts } = props
  if (!posts.length) return { published: [] }
  const now = props.now ?? new Date()
  const prepared: {
    post: PortfolioBatchPost
    entry: Awaited<ReturnType<typeof loadContent>>['entry']
    slug: string
    url: string
    videoUrl?: string
  }[] = []
  const writtenPaths: string[] = []

  for (const post of posts) {
    const { entry } = await loadContent({ project, id: post.contentId })
    const result = await preparePortfolioPost({ project, site, entry, now })
    prepared.push({ post, entry, ...result })
    writtenPaths.push(...result.writtenPaths)
  }

  if (site.validateCommand) {
    await execFileAsync('sh', ['-c', site.validateCommand], {
      cwd: site.path,
      timeout: 180_000,
    })
  }

  await runGitOrThrow({
    root: site.path,
    args: ['add', '--', ...writtenPaths],
    isolateEnv: true,
  })
  const summary =
    prepared.length === 1
      ? `content: publish "${prepared[0]!.entry.metadata.title.trim()}"`
      : `content: publish ${prepared.length} scheduled posts`
  const trailers = prepared
    .map((item) => `Agent-Center-Content: ${item.post.contentId}`)
    .join('\n')
  await runGitOrThrow({
    root: site.path,
    args: ['commit', '-m', `${summary}\n\n${trailers}`],
    isolateEnv: true,
  })
  const commitSha = await runGitOrThrow({
    root: site.path,
    args: ['rev-parse', 'HEAD'],
    isolateEnv: true,
  })
  if (!props.skipPush && site.branch) {
    await runGitOrThrow({
      root: site.path,
      args: ['push', 'origin', site.branch],
      isolateEnv: true,
      timeoutMs: 120_000,
    })
  }

  const publishedAt = now.toISOString().replace(/\.\d{3}Z$/, 'Z')
  const published: PortfolioBatchResult['published'] = []
  for (const item of prepared) {
    const { entry } = await loadContent({ project, id: item.post.contentId })
    if (entry.token) {
      const schedule = entry.metadata.schedule.filter(
        (send) =>
          !sameSend(send, {
            destination: PORTFOLIO_DESTINATION,
            scheduledAt: item.post.scheduledAt,
          }),
      )
      await mutateContent({
        project,
        request: {
          action: 'update',
          id: entry.id,
          expected: entry.token,
          fields: {
            status: 'published',
            ...(schedule.length !== entry.metadata.schedule.length ? { schedule } : {}),
            publications: [
              ...entry.metadata.publications.filter(
                (pub) =>
                  !(
                    pub.destination === PORTFOLIO_DESTINATION &&
                    pub.accountId === item.post.accountId
                  ),
              ),
              {
                id: item.post.itemId,
                destination: PORTFOLIO_DESTINATION,
                accountId: item.post.accountId,
                status: 'published',
                publishedAt,
                url: item.url,
                externalId: commitSha,
                verification: 'provider-confirmed',
              },
            ],
          },
        },
      })
    }
    await syncEditorialStatus({ project, contentId: item.post.contentId }).catch(
      () => undefined,
    )
    published.push({
      itemId: item.post.itemId,
      contentId: item.post.contentId,
      url: item.url,
      videoUrl: item.videoUrl,
    })
  }
  return { published, commitSha }
}
