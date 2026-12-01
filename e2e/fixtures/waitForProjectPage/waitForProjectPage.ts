import type { Page } from '@playwright/test'

/**
 * The app window once it shows the project page. The launch screen and the
 * Projects window come first, so this waits for a project route.
 */
export async function waitForProjectPage(props: {
  /** The app's open pages, read again on every check. */
  pages: () => Page[]
  /** `projects` waits for the Projects screen instead of a project. */
  screen?: 'project' | 'projects'
  timeoutMs?: number
}): Promise<{ page: Page }> {
  const deadline = Date.now() + (props.timeoutMs ?? 60_000)
  const pattern =
    props.screen === 'projects'
      ? /^http:\/\/127\.0\.0\.1:\d+\/#\/projects/
      : /^http:\/\/127\.0\.0\.1:\d+\/#\/(?!projects)/
  const isProjectPage = (page: Page): boolean => pattern.test(page.url())
  while (Date.now() < deadline) {
    const page = props.pages().find(isProjectPage)
    if (page) {
      await page.waitForLoadState('domcontentloaded')
      return { page }
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  throw new Error(
    `The project page did not open. Pages: ${props
      .pages()
      .map((page) => page.url())
      .join(', ')}`,
  )
}
