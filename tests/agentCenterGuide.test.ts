import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import type {
  AgentModelConfig,
  AgentModelSettings,
} from '../src/schemas/agentModel.schema'
import { guideModelChoice } from '../src/core/agents/agentModelSettings/agentModelSettingsStore/utils/normalizeModelChoice/normalizeModelChoice'
import {
  GUIDE_READ_ONLY_TOOLS,
  askAgentCenter,
  guideClaudeArgs,
  guidePrompt,
  guideModel,
} from '../src/modules/agentCenterGuide/core/askAgentCenter/askAgentCenter'
import {
  GUIDE_MCP_SERVER_NAME,
  resolveGuideCapability,
} from '../src/modules/agentCenterGuide/server/guideCapability/guideCapability'
import { runtimeCapabilityAdapters } from '../src/server/agents/agentCapabilities/runtimeCapabilityAdapters/runtimeCapabilityAdapters'

function model(props: Partial<AgentModelConfig> & { id: string }): AgentModelConfig {
  return {
    label: props.id,
    provider: 'Anthropic',
    model: props.id,
    runtime: 'claude',
    enabled: true,
    auth: { type: 'cli' },
    ...props,
  } as AgentModelConfig
}

test('without a choice the guide answers with Haiku; it only ever picks an enabled Claude model', () => {
  const selectable = [
    model({ id: 'gpt', runtime: 'codex' }),
    model({ id: 'opus', model: 'claude-opus-5-5' }),
    model({ id: 'haiku', model: 'claude-haiku-5-5' }),
  ]
  const choose = (requested?: string) =>
    guideModelChoice({ requested, selectable, fallbackModelId: 'gpt' }).modelId
  assert.equal(choose(), 'haiku')
  assert.equal(choose('opus'), 'opus')
  assert.equal(choose('gpt'), 'haiku')
  assert.equal(choose('removed'), 'haiku')
  assert.equal(
    guideModelChoice({
      requested: undefined,
      selectable: [selectable[1]!],
      fallbackModelId: 'gpt',
    }).modelId,
    'opus',
  )
  assert.equal(
    guideModelChoice({
      requested: 'gpt',
      selectable: [selectable[0]!],
      fallbackModelId: 'gpt',
    }).modelId,
    'gpt',
  )

  const settings = {
    schemaVersion: 1,
    defaultModelId: 'gpt',
    defaultEffort: 'high',
    codexAccountId: null,
    providerDefaults: {},
    typeDefaults: {},
    models: selectable.map((entry) => ({ ...entry, efforts: ['low', 'medium', 'high'] })),
  } as unknown as AgentModelSettings
  const chosen = guideModel({ settings })
  assert.equal(chosen.model?.id, 'haiku')
  assert.equal(chosen.effort, 'medium')
  assert.equal(
    guideModel({ settings: { ...settings, guideModelId: 'gpt' } }).model?.id,
    'haiku',
  )
  const onlyCodex = { ...settings, models: [settings.models[0]!] }
  assert.equal(guideModel({ settings: onlyCodex }).model, null)
})

test('the answering agent only reads code: no shell, edits, MCP servers or hooks', () => {
  const { args } = guideClaudeArgs({ projectRoot: '/projects/storm' })
  const after = (flag: string) => args[args.indexOf(flag) + 1]
  assert.ok(args.includes('--restricted'))
  assert.equal(after('--tools'), GUIDE_READ_ONLY_TOOLS.join(','))
  assert.equal(after('--allowedTools'), 'Read,Grep,Glob')
  assert.ok(args.includes('--strict-mcp-config'))
  assert.equal(after('--mcp-config'), '{"mcpServers":{}}')
  assert.equal(after('--add-dir'), '/projects/storm')
  assert.match(after('--settings') ?? '', /"disableAllHooks":true/)
  assert.ok(!args.some((arg) => /Bash|Edit|Write/.test(arg)))
  assert.match(
    guidePrompt({ question: ' What is Content Studio? ', projectRoot: '/projects/storm' })
      .prompt,
    /Asking project root: \/projects\/storm\n\nQuestion:\nWhat is Content Studio\?$/,
  )
})

test('an empty question is refused before any model runs', async () => {
  await assert.rejects(
    askAgentCenter({
      question: '   ',
      home: '/agent-center',
      projectRoot: '/projects/storm',
      run: async () => {
        throw new Error('must not run')
      },
    }),
    /Ask a question about Agent Center/,
  )
})

test('project conversations get the guide server with only path settings forwarded', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'ac-guide-home-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  await mkdir(join(home, 'src', 'mcp'), { recursive: true })
  await writeFile(join(home, 'src', 'mcp', 'guideServer.ts'), '')
  await mkdir(join(home, 'node_modules', 'tsx', 'dist'), { recursive: true })
  await writeFile(join(home, 'node_modules', 'tsx', 'dist', 'cli.mjs'), '')

  const env = {
    AGENT_CENTER_HOME: home,
    AGENT_CENTER_GLOBAL_SETTINGS_ROOT: '/settings/global',
    AC_ROOT: '/projects/storm',
    ANTHROPIC_API_KEY: 'secret',
    AGENT_CENTER_BROWSER_CONTROL_TOKEN: 'secret',
  }
  const { server, guidance } = resolveGuideCapability({
    root: '/projects/storm',
    env,
    execPath: '/bin/electron',
  })
  assert.equal(server?.name, GUIDE_MCP_SERVER_NAME)
  assert.equal(server?.command, '/bin/electron')
  assert.deepEqual(server?.args, [
    join(home, 'node_modules', 'tsx', 'dist', 'cli.mjs'),
    join(home, 'src', 'mcp', 'guideServer.ts'),
  ])
  assert.deepEqual(server?.env, {
    ELECTRON_RUN_AS_NODE: '1',
    AGENT_CENTER_GLOBAL_SETTINGS_ROOT: '/settings/global',
    AC_ROOT: '/projects/storm',
    AGENT_CENTER_HOME: home,
    AGENT_CENTER_GUIDE_PROJECT_ROOT: '/projects/storm',
  })
  assert.match(guidance ?? '', /ask_agent_center/)

  assert.equal(resolveGuideCapability({ root: home, env }).server, null)
  assert.equal(resolveGuideCapability({ root: '/projects/storm', env: {} }).server, null)
})

test('Codex approves the read-only guide and gives it time to answer', async () => {
  const { launch } = await runtimeCapabilityAdapters.codex.prepare({
    capabilities: {
      mcpServers: [
        {
          name: GUIDE_MCP_SERVER_NAME,
          command: '/bin/node',
          args: ['guide.cjs'],
          env: {},
        },
        { name: 'custom-tools', command: '/bin/custom', args: [], env: {} },
      ],
      promptAddenda: [],
    },
  })
  assert.ok(
    launch.cliArgs.includes(
      'mcp_servers.agent_center_guide.default_tools_approval_mode="approve"',
    ),
  )
  assert.ok(
    launch.cliArgs.includes('mcp_servers.agent_center_guide.tool_timeout_sec=600'),
  )
  assert.ok(
    !launch.cliArgs.some((arg) =>
      arg.startsWith('mcp_servers.custom_tools.default_tools'),
    ),
  )
})
