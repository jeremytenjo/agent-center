import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

import {
  _electron as electron,
  type ElectronApplication,
  type Page,
} from '@playwright/test'

import { createTestProject } from '../createTestProject/createTestProject'
import { waitForProjectPage } from '../waitForProjectPage/waitForProjectPage'

const repositoryRoot = resolve(import.meta.dirname, '..', '..', '..')

export type LaunchedApp = {
  app: ElectronApplication
  /** The project window, or the Projects window when no project was opened. */
  window: Page
  /** The project's Agent Center server, e.g. http://127.0.0.1:5321. */
  serverUrl: string
  project: { root: string; featureId: string }
  /** Every turn the fake Claude CLI answered, oldest first. */
  claudeTurns: () => Promise<{ pid: number; args: string[]; input: string }[]>
  /**
   * The same turns without the one-shot call that names a conversation from its
   * first message, which runs in its own process on the naming model.
   */
  conversationTurns: () => Promise<{ pid: number; args: string[]; input: string }[]>
  /** Calls the project's Agent Center API and returns the parsed JSON body. */
  api: <T>(props: { path: string; method?: string; body?: unknown }) => Promise<T>
  close: () => Promise<void>
}

/**
 * Launches the desktop app from source on a new test project (see
 * `createTestProject`), with the fake Claude CLI instead of the real one.
 */
export async function launchApp(
  props: {
    /** false starts on the Projects screen with the test project not yet listed. */
    openProject?: boolean
    /** Extra project files, as for `createTestProject`. */
    files?: Record<string, string>
    /** Extra environment for the app, for example the fake Claude CLI's scripts. */
    env?: Record<string, string>
    /** The project folder's name, as for `createTestProject`. */
    name?: string
  } = {},
): Promise<{ launched: LaunchedApp }> {
  const openProject = props.openProject !== false
  const { project } = await createTestProject({
    register: openProject,
    ...(props.files ? { files: props.files } : {}),
    ...(props.name ? { name: props.name } : {}),
  })
  const record = join(project.userData, 'fake-claude.jsonl')
  const app = await electron.launch({
    args: ['.', ...(openProject ? [`--project=${project.root}`] : [])],
    cwd: repositoryRoot,
    env: {
      ...project.env,
      // This checkout's renderer, not a prebuilt one that may be left in
      // desktop/.build from an earlier build and no longer match the source.
      AGENT_CENTER_SOURCE: '1',
      AC_CLAUDE_COMMAND: join(repositoryRoot, 'tests', 'helpers', 'fakeClaude.mjs'),
      FAKE_CLAUDE_RECORD: record,
      FAKE_CLAUDE_AUTH_LOG: join(project.userData, 'fake-claude-auth.log'),
      FAKE_CLAUDE_SDK_DIR: join(
        repositoryRoot,
        'node_modules',
        '@modelcontextprotocol',
        'sdk',
      ),
      ...props.env,
    },
  })
  const claudeTurns = async () =>
    (await readFile(record, 'utf8').catch(() => ''))
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as { pid: number; args: string[]; input: string })
  const { page: window } = await waitForProjectPage({
    pages: () => app.windows(),
    screen: openProject ? 'project' : 'projects',
  })
  return {
    launched: {
      app,
      window,
      serverUrl: new URL(window.url()).origin,
      project: { root: project.root, featureId: project.featureId },
      claudeTurns,
      conversationTurns: async () =>
        (await claudeTurns()).filter(
          (turn) => !turn.input.startsWith('Name this conversation'),
        ),
      api: async <T>(props: { path: string; method?: string; body?: unknown }) => {
        const response = await fetch(`${new URL(window.url()).origin}${props.path}`, {
          method: props.method ?? (props.body === undefined ? 'GET' : 'POST'),
          headers: { 'content-type': 'application/json' },
          ...(props.body === undefined ? {} : { body: JSON.stringify(props.body) }),
        })
        const text = await response.text()
        if (!response.ok)
          throw new Error(`${props.path} returned HTTP ${response.status}: ${text}`)
        return JSON.parse(text) as T
      },
      close: async () => {
        await app.close().catch(() => undefined)
        await project.cleanup()
      },
    },
  }
}
