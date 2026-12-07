import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

test('model fixtures launched from a desktop environment write to the test project', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'agent-center-test-isolation-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const project = join(directory, 'fixture-project')
  const globalSettings = join(directory, 'desktop-global')
  const projectSettings = join(directory, 'desktop-project')
  const projects = join(directory, 'desktop-projects')
  const userData = join(directory, 'desktop-profile')
  await execFileAsync(
    process.execPath,
    [
      '--import',
      'tsx',
      '--import',
      './tests/setupTestEnv.ts',
      '--input-type=module',
      '-e',
      `
        import assert from 'node:assert/strict'
        import { createAgentModel } from './src/core/agents/agentModelSettings/agentModelSettings.ts'
        assert.notEqual(process.env.AGENT_CENTER_USER_DATA, process.argv[2])
        await createAgentModel({
          root: process.argv[1],
          input: {
            id: 'fixture-codex',
            label: 'Fixture Codex',
            provider: 'openai',
            providerName: 'OpenAI',
            model: 'test',
            runtime: 'codex',
            command: process.env.AC_CODEX_COMMAND,
            auth: { type: 'cli' },
            enabled: true,
          },
        })
      `,
      project,
      userData,
    ],
    {
      env: {
        ...process.env,
        AC_ROOT: project,
        AGENT_CENTER_GLOBAL_SETTINGS_ROOT: globalSettings,
        AGENT_CENTER_SETTINGS_ROOT: projectSettings,
        AGENT_CENTER_PROJECT_SETTINGS_DIR: projects,
        AGENT_CENTER_USER_DATA: userData,
      },
    },
  )
  assert.ok((await stat(join(project, '.agent-center', 'agent-models.json'))).isFile())
  await Promise.all(
    [globalSettings, projectSettings, projects, userData].map((path) =>
      assert.rejects(stat(path), { code: 'ENOENT' }),
    ),
  )
})
