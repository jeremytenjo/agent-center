import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

import { expect, test, type Locator, type Page } from '@playwright/test'

import { connectClaude } from '../fixtures/connectClaude/connectClaude'
import { launchApp, type LaunchedApp } from '../fixtures/launchApp/launchApp'

const signInError = /Claude is not signed in for this project/
const loadErrors = [
  'Can’t reach Agent Center',
  'Agent Center ran into a problem',
  'Couldn’t load this page',
]

/** Starts a new Task agent from the rail and returns its composer. */
async function startTaskAgent(
  window: Page,
): Promise<{ rail: Locator; composer: Locator }> {
  const rail = window.getByRole('complementary', { name: 'Agent conversations' })
  // An open conversation replaces the list; go back to it first.
  const back = rail.getByRole('button', { name: 'Back to agent conversations' })
  const newAgent = rail.getByRole('button', { name: 'New Agent' }).first()
  await expect(back.or(newAgent).first()).toBeVisible()
  if (await back.isVisible()) await back.click()
  await newAgent.click()
  // New Agent opens a composer that starts a Task by default; the first
  // message creates the conversation and swaps in its own composer.
  await expect(rail.getByRole('button', { name: 'Agent type: Task' })).toBeVisible()
  return {
    rail,
    composer: rail.getByRole('textbox', { name: /^Message (a new|this) agent/ }),
  }
}

async function send(props: { rail: Locator; composer: Locator; message: string }) {
  await props.composer.fill(props.message)
  await props.composer.press('Enter')
  await expect(props.composer).toHaveValue('')
  // The turn is over once Send is back in place of Stop.
  await expect(props.rail.getByRole('button', { name: 'Send message' })).toBeVisible({
    timeout: 30_000,
  })
}

/**
 * Fails if any of the given texts shows up while `action` runs. The errors
 * this guards against appear for a moment and go away again, so a single
 * check at the end would miss them.
 */
async function neverShows<T>(props: {
  window: Page
  texts: (string | RegExp)[]
  action: () => Promise<T>
}): Promise<T> {
  const seen: string[] = []
  let watching = true
  const watch = (async () => {
    while (watching) {
      for (const text of props.texts) {
        const visible = await props.window
          .getByText(text)
          .first()
          .isVisible()
          .catch(() => false)
        if (visible) seen.push(String(text))
      }
      await props.window.waitForTimeout(100).catch(() => undefined)
    }
  })()
  try {
    return await props.action()
  } finally {
    watching = false
    await watch
    expect(seen, `appeared: ${[...new Set(seen)].join(', ')}`).toEqual([])
  }
}

test.describe('an agent response in the conversation rail', () => {
  let launched: LaunchedApp
  let site: Server
  let siteUrl: string

  test.beforeAll(async () => {
    site = createServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/html' })
      response.end('<!doctype html><title>Linked page</title><h1>Linked page</h1>')
    })
    await new Promise<void>((resolve) => site.listen(0, '127.0.0.1', resolve))
    siteUrl = `http://127.0.0.1:${(site.address() as AddressInfo).port}/linked`
    launched = (
      await launchApp({
        // Every other `claude auth status` probe goes unanswered, as when the
        // CLI is slow or busy. That must never read as signed out.
        env: { FAKE_CLAUDE_AUTH_SCRIPT: 'in,fail' },
      })
    ).launched
    await connectClaude({ launched })
    await launched.window.reload()
  })

  test.afterAll(async () => {
    await launched?.close()
    site?.close()
  })

  test('keeps the changes card under the response that made the edit', async () => {
    const window = launched.window
    const { rail, composer } = await startTaskAgent(window)
    await send({ rail, composer, message: 'edit:notes/changed.txt' })

    const reply = rail.getByText('Edited notes/changed.txt.')
    const card = rail.getByText('Edited 1 file', { exact: true })
    await expect(reply).toBeVisible()
    await expect(card).toBeVisible()
    await expect(rail.getByText('notes/changed.txt', { exact: true })).toBeVisible()

    // A later turn that edits nothing keeps the earlier card and adds none.
    await send({ rail, composer, message: 'Commit the changes' })
    await expect(rail.getByText('Fake Claude received: Commit the changes')).toBeVisible()
    await expect(card).toHaveCount(1)

    // The card is saved with the response, so it survives a reload.
    await window.reload()
    await expect(reply).toBeVisible()
    await expect(card).toHaveCount(1)
    const replyBox = await reply.boundingBox()
    const cardBox = await card.boundingBox()
    const laterBox = await rail
      .getByText('Fake Claude received: Commit the changes')
      .boundingBox()
    expect(replyBox && cardBox && laterBox).toBeTruthy()
    expect(cardBox!.y).toBeGreaterThan(replyBox!.y)
    expect(cardBox!.y).toBeLessThan(laterBox!.y)
  })

  test('opens a link from a response in the Browser panel', async () => {
    const window = launched.window
    const { rail, composer } = await startTaskAgent(window)
    await send({ rail, composer, message: `link:${siteUrl}` })

    const windowsBefore = launched.app.windows().length
    await rail.getByRole('link', { name: 'the test site' }).click()

    await expect
      .poll(() => launched.app.windows().some((candidate) => candidate.url() === siteUrl))
      .toBe(true)
    const address = window
      .getByRole('combobox', { name: 'Content tab address' })
      .filter({ visible: true })
    await expect(address).toHaveValue(siteUrl)
    // The page opened in a Browser panel tab, not a separate app window.
    const appWindows = launched.app
      .windows()
      .filter((candidate) => candidate.url().startsWith(launched.serverUrl))
    expect(appWindows.length).toBeLessThanOrEqual(windowsBefore)
  })

  test('shows no sign-in or load error while the page loads and polls', async () => {
    const window = launched.window
    await neverShows({
      window,
      texts: [signInError, ...loadErrors],
      action: async () => {
        await window.reload()
        const { rail, composer } = await startTaskAgent(window)
        await send({ rail, composer, message: 'Hello' })
        // Long enough for the status cache to expire and several unanswered
        // probes to happen while the conversation polls.
        await window.waitForTimeout(12_000)
      },
    })
  })
})
