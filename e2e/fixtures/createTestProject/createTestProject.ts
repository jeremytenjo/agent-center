import { execFileSync } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { registerProject } from '../../../desktop/projects/projects'
import { ensureFeatureWorktree } from '../../../src/core/features/featureWorktrees/featureWorktrees'
import { createTempRepository } from '../../../tests/helpers/fixtures'

export type TestProject = {
  /** The project's real path (macOS temp paths resolve through /private). */
  root: string
  featureId: string
  /** A user data folder of its own, with the project already in the app's list. */
  userData: string
  /** The environment the app runs with: this user data and no ELECTRON_RUN_AS_NODE. */
  env: Record<string, string>
  cleanup: () => Promise<void>
}

/**
 * A temporary Git project with one approved feature and its feature workspace,
 * plus an empty app user data folder that lists it (unless `register` is false).
 * The app never touches the developer's projects, settings, or a running
 * Agent Center.
 */
export async function createTestProject(
  props: {
    register?: boolean
    /** Extra files, by path from the project root, committed with the rest. Replaces a default file of the same path. */
    files?: Record<string, string>
    /** The project folder's name, which the app shows; a random temporary name otherwise. */
    name?: string
  } = {},
): Promise<{ project: TestProject }> {
  const repository = await createTempRepository({
    id: 'checkout',
    ...(props.name ? { name: props.name } : {}),
  })
  await writeFile(
    join(repository.root, 'agent-center.config.ts'),
    "export default { features: { path: 'features' } }\n",
  )
  // A dev script completes project setup, so the setup assistant does not open
  // itself over the conversation a test is using.
  await writeFile(
    join(repository.root, 'package.json'),
    `${JSON.stringify({ name: 'e2e-project', private: true, scripts: { dev: 'node -e ""' } }, null, 2)}\n`,
  )
  // Feature and agent worktrees live under the project's own .agent-center folder,
  // and Agent Center installs its authoring types into node_modules.
  await writeFile(join(repository.root, '.gitignore'), '/.agent-center/\nnode_modules/\n')
  await Promise.all(
    Object.entries(props.files ?? {}).map(async ([path, content]) => {
      await mkdir(dirname(join(repository.root, path)), { recursive: true })
      await writeFile(join(repository.root, path), content)
    }),
  )
  execFileSync('git', ['init', '--quiet', '--initial-branch=main'], {
    cwd: repository.root,
  })
  execFileSync('git', ['add', '.'], { cwd: repository.root })
  execFileSync(
    'git',
    [
      '-c',
      'user.name=E2E',
      '-c',
      'user.email=e2e@example.com',
      'commit',
      '--quiet',
      '-m',
      'init',
    ],
    { cwd: repository.root },
  )
  // The desktop app shows a feature inside its own workspace, as for a drafted feature.
  await ensureFeatureWorktree({ root: repository.root, featureId: repository.featureId })
  // Real path, as the app resolves its own: macOS temp folders sit behind a /var symlink.
  const userData = realpathSync(
    await mkdtemp(join(tmpdir(), 'agent-center-e2e-user-data-')),
  )
  const root = realpathSync(repository.root)
  // `--project` opens only a project the app already lists.
  if (props.register !== false)
    registerProject({
      directory: root,
      file: join(userData, 'projects.json'),
      legacyFile: join(userData, 'project.json'),
    })
  // The app adds its own checkout to the list on first launch; this marks that done.
  await writeFile(join(userData, 'agent-center-project-listed'), `${root}\n`)
  const env: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] =>
          typeof entry[1] === 'string' &&
          // The test runner's own loader flags would reach every shell and agent.
          // A launcher inherited from Agent Center would let the app under
          // test write a login item for this checkout.
          !['ELECTRON_RUN_AS_NODE', 'NODE_OPTIONS', 'AGENT_CENTER_LAUNCHER'].includes(
            entry[0],
          ),
      ),
    ),
    // The app, its project servers and their agents are tests: the database
    // layer refuses the installation's own files, and these name the copies.
    AGENT_CENTER_TEST: '1',
    AGENT_CENTER_USER_DATA: userData,
    AGENT_CENTER_DATABASE_PATH: join(userData, 'agent-center.sqlite'),
    AGENT_CENTER_ACTIVITY_SPOOL: join(userData, 'activity-ingestion.sqlite'),
    AGENT_CENTER_CODEX_ACCOUNTS: join(userData, 'codex-accounts'),
    AGENT_CENTER_CLAUDE_ACCOUNTS: join(userData, 'claude-accounts'),
  }
  return {
    project: {
      root,
      featureId: repository.featureId,
      userData,
      env,
      cleanup: async () => {
        await repository.cleanup()
        // Exited processes can still be flushing into user data for a moment.
        await rm(userData, {
          recursive: true,
          force: true,
          maxRetries: 5,
          retryDelay: 200,
        })
      },
    },
  }
}
