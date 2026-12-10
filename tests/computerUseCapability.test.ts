import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'

import {
  computerUseExecutable,
  readComputerUseSettings,
  readComputerUseStatus,
  writeComputerUseSettings,
} from '../src/core/agents/computerUse/computerUse'
import { agentModelRuntimeSchema } from '../src/schemas/agentModel.schema'
import {
  COMPUTER_USE_PROMPT_NOTE,
  resolveAgentCapabilities,
} from '../src/server/agents/agentCapabilities/resolveAgentCapabilities/resolveAgentCapabilities'
import { prepareRuntimeCapabilities } from '../src/server/agents/agentCapabilities/runtimeCapabilityAdapters/runtimeCapabilityAdapters'

const MAC_EXECUTABLE = [
  'node_modules',
  'open-computer-use',
  'dist',
  'Open Computer Use.app',
  'Contents',
  'MacOS',
  'OpenComputerUse',
]

async function fixture(
  t: test.TestContext,
): Promise<{ home: string; executable: string }> {
  const directory = await mkdtemp(join(tmpdir(), 'ac-computer-use-'))
  const home = join(directory, 'home')
  const executable = join(home, ...MAC_EXECUTABLE)
  await mkdir(dirname(executable), { recursive: true })
  await writeFile(executable, '')
  const previous = process.env.AGENT_CENTER_GLOBAL_SETTINGS_ROOT
  process.env.AGENT_CENTER_GLOBAL_SETTINGS_ROOT = join(directory, 'global')
  t.after(async () => {
    if (previous === undefined) delete process.env.AGENT_CENTER_GLOBAL_SETTINGS_ROOT
    else process.env.AGENT_CENTER_GLOBAL_SETTINGS_ROOT = previous
    await rm(directory, { recursive: true, force: true })
  })
  return { home, executable }
}

const desktopEnv = { AGENT_CENTER_DESKTOP: '1' }

test('computer use resolves the bundled executable for the platform', async (t) => {
  const { home, executable } = await fixture(t)
  assert.equal(
    computerUseExecutable({ home, platform: 'darwin', arch: 'arm64' }).executable,
    executable,
  )
  assert.equal(
    computerUseExecutable({ home, platform: 'linux', arch: 'x64' }).executable,
    null,
  )
  assert.equal(
    computerUseExecutable({ home, platform: 'aix', arch: 'ppc64' }).executable,
    null,
  )
})

test('computer use is off until enabled and then reaches every runtime', async (t) => {
  if (process.platform !== 'darwin')
    return t.skip('fixture uses the macOS executable path')
  const { home, executable } = await fixture(t)

  assert.equal(readComputerUseSettings().settings.enabled, false)
  const off = resolveAgentCapabilities({ env: desktopEnv, home }).capabilities
  assert.ok(!off.mcpServers.some((server) => server.name === 'agent-center-computer'))
  assert.ok(!off.promptAddenda.includes(COMPUTER_USE_PROMPT_NOTE))

  await writeComputerUseSettings({ settings: { enabled: true } })
  assert.deepEqual(readComputerUseStatus({ home }).status, {
    available: true,
    installed: true,
    enabled: true,
  })

  const on = resolveAgentCapabilities({ env: desktopEnv, home }).capabilities
  assert.deepEqual(
    on.mcpServers.find((server) => server.name === 'agent-center-computer'),
    {
      name: 'agent-center-computer',
      command: executable,
      args: ['mcp'],
      env: {
        OPEN_COMPUTER_USE_DISABLE_APP_AGENT_PROXY: '1',
        OPEN_COMPUTER_USE_VIRTUAL_DISPLAY_ENABLED: 'true',
      },
    },
  )
  assert.ok(on.promptAddenda.includes(COMPUTER_USE_PROMPT_NOTE))

  const tempDirectory = await mkdtemp(join(tmpdir(), 'ac-computer-use-launch-'))
  t.after(() => rm(tempDirectory, { recursive: true, force: true }))
  for (const runtime of agentModelRuntimeSchema.options) {
    const { launch } = await prepareRuntimeCapabilities({
      runtime,
      capabilities: on,
      tempDirectory,
    })
    const serialized = [
      ...launch.cliArgs,
      ...launch.dshPatchLines,
      JSON.stringify(launch.mcpServers ?? []),
      launch.mcpConfigFile ? await readFile(launch.mcpConfigFile, 'utf8') : '',
    ].join('\n')
    assert.ok(
      serialized.includes('OpenComputerUse') &&
        serialized.includes('OPEN_COMPUTER_USE_DISABLE_APP_AGENT_PROXY'),
      `${runtime} did not receive the computer use server.`,
    )
    assert.ok(launch.promptAddenda.includes(COMPUTER_USE_PROMPT_NOTE))
  }
})

test('computer use needs the desktop app', async (t) => {
  const { home } = await fixture(t)
  await writeComputerUseSettings({ settings: { enabled: true } })
  const capabilities = resolveAgentCapabilities({ env: {}, home }).capabilities
  assert.ok(
    !capabilities.mcpServers.some((server) => server.name === 'agent-center-computer'),
  )

  delete process.env.AGENT_CENTER_GLOBAL_SETTINGS_ROOT
  assert.equal(readComputerUseStatus({ home }).status.available, false)
  await assert.rejects(writeComputerUseSettings({ settings: { enabled: true } }))
})
