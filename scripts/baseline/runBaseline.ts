/**
 * Baseline harness: times Agent Center's agent turns against a scripted mock
 * of the Anthropic Messages API, using the real Claude Code CLI. No model, no
 * account, and no cost are involved, so the numbers chart the harness alone:
 * process starts, session loads, MCP server starts, and whether each request
 * keeps the prompt cache usable.
 *
 *   npm run baseline -- [--turns 5] [--latency 0] [--out results.json]
 *
 * Needs the Claude Code CLI (`claude`, or BASELINE_CLAUDE=/path/to/claude).
 */
import { execFileSync, spawn } from 'node:child_process'
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  createAgentConversation,
  getAgentConversation,
} from '../../src/core/agents/agentConversations/agentConversations'
import { connectClaudeProvider } from '../../src/core/agents/agentModelSettings/agentModelSettings'
import { createFeatureAgent } from '../../src/core/agents/featureAgents/featureAgents'
import { proposeDecisionDraft } from '../../src/core/decisions/decisionDrafts/decisionDrafts'
import { loadFeatureBundle } from '../../src/core/features/loadFeatureBundle/loadFeatureBundle'
import { mutateFeatureState } from '../../src/core/repositories/stateRepository/stateRepository'
import { createAgentRunner } from '../../src/server/agents/agentRunner/agentRunner'
import { createConversationRunner } from '../../src/server/agents/conversationRunner/conversationRunner'
import { createTempRepository } from '../../tests/helpers/fixtures'
import {
  checkPromptPrefix,
  type PrefixReport,
} from './checkPromptPrefix/checkPromptPrefix'
import { createMockAnthropicServer } from './createMockAnthropicServer/createMockAnthropicServer'

type ScenarioResult = {
  scenario: string
  turnsMs: number[]
  processesStarted: number
  prefix: PrefixReport
}

const MODEL = 'claude-sonnet-5-5'

function readFlag(props: { name: string; fallback: string }): string {
  const index = process.argv.indexOf(`--${props.name}`)
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1]! : props.fallback
}

function median(props: { values: number[] }): number {
  const sorted = [...props.values].sort((left, right) => left - right)
  return sorted.length ? sorted[Math.floor(sorted.length / 2)]! : 0
}

async function waitFor(props: {
  check: () => Promise<boolean>
  label: string
  describe?: () => Promise<string>
}): Promise<void> {
  const deadline = Date.now() + 30_000
  const poll = async (): Promise<void> => {
    if (await props.check()) return
    if (Date.now() > deadline)
      throw new Error(
        `Timed out waiting for ${props.label}.${props.describe ? ` ${await props.describe()}` : ''}`,
      )
    await new Promise((resolve) => setTimeout(resolve, 10))
    return poll()
  }
  return poll()
}

/** Runs `step` once per turn, in order, and returns how long each took. */
async function timeTurns(props: {
  turns: number
  step: (turn: number) => Promise<void>
}): Promise<number[]> {
  return Array.from({ length: props.turns }, (_, index) => index).reduce<
    Promise<number[]>
  >(
    (previous, turn) =>
      previous.then(async (times) => {
        const started = performance.now()
        await props.step(turn)
        return [...times, Math.round(performance.now() - started)]
      }),
    Promise.resolve([]),
  )
}

/**
 * A stand-in `claude` command for Agent Center's runners: it reports a signed-in
 * account, logs each start, and runs the real CLI against the mock API with a
 * private config directory, so nothing of the user's setup is read or changed.
 */
async function writeClaudeWrapper(props: {
  directory: string
  realClaude: string
  apiUrl: string
  configDir: string
  spawnLog: string
}): Promise<{ command: string }> {
  const command = join(props.directory, 'claude')
  const source = `#!/usr/bin/env node
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const args = process.argv.slice(2)
if (args[0] === 'auth' && args[1] === 'status') {
  console.log(JSON.stringify({ loggedIn: true, email: 'baseline@example.com' }))
  process.exit(0)
}
fs.appendFileSync(${JSON.stringify(props.spawnLog)}, JSON.stringify({ at: Date.now(), args }) + '\\n')
const env = { ...process.env, ANTHROPIC_BASE_URL: ${JSON.stringify(props.apiUrl)}, ANTHROPIC_AUTH_TOKEN: 'baseline', CLAUDE_CONFIG_DIR: ${JSON.stringify(props.configDir)}, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' }
delete env.ANTHROPIC_API_KEY
const child = spawn(${JSON.stringify(props.realClaude)}, args, { stdio: 'inherit', env })
;['SIGTERM', 'SIGINT'].forEach((signal) => process.on(signal, () => child.kill(signal)))
child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)))
`
  await writeFile(command, source, 'utf8')
  await chmod(command, 0o755)
  return { command }
}

async function countSpawns(props: { spawnLog: string }): Promise<number> {
  const text = await readFile(props.spawnLog, 'utf8').catch(() => '')
  return text.split('\n').filter(Boolean).length
}

/** The real CLI, one process per turn, resuming the session each time: the cost of a cold turn. */
async function runCliPerTurn(props: {
  realClaude: string
  env: NodeJS.ProcessEnv
  cwd: string
  turns: number
}): Promise<{ turnsMs: number[]; processesStarted: number }> {
  let session = ''
  const turnsMs = await timeTurns({
    turns: props.turns,
    step: (turn) =>
      new Promise((resolve, reject) => {
        const child = spawn(
          props.realClaude,
          [
            '-p',
            '--output-format',
            'stream-json',
            '--verbose',
            '--model',
            MODEL,
            ...(session ? ['--resume', session] : []),
          ],
          { cwd: props.cwd, env: props.env, stdio: ['pipe', 'pipe', 'pipe'] },
        )
        let buffer = ''
        child.stdout.on('data', (chunk: Buffer) => {
          buffer += String(chunk)
          const match = /"session_id":"([^"]+)"/.exec(buffer)
          if (match) session = match[1]!
        })
        child.on('error', reject)
        child.on('close', () =>
          buffer.includes('"type":"result"')
            ? resolve()
            : reject(new Error(buffer.slice(-500))),
        )
        child.stdin.end(`Turn ${turn + 1}.\n`)
      }),
  })
  return { turnsMs, processesStarted: props.turns }
}

/** The real CLI, one process for every turn, with turns sent as stream-json lines. */
async function runCliPersistent(props: {
  realClaude: string
  env: NodeJS.ProcessEnv
  cwd: string
  turns: number
}): Promise<{ turnsMs: number[]; processesStarted: number }> {
  const child = spawn(
    props.realClaude,
    [
      '-p',
      '--input-format',
      'stream-json',
      '--output-format',
      'stream-json',
      '--verbose',
      '--model',
      MODEL,
    ],
    { cwd: props.cwd, env: props.env, stdio: ['pipe', 'pipe', 'pipe'] },
  )
  let results = 0
  let buffer = ''
  child.stdout.on('data', (chunk: Buffer) => {
    buffer += String(chunk)
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''
    lines.forEach((line) => {
      if (line.includes('"type":"result"')) results += 1
    })
  })
  try {
    const turnsMs = await timeTurns({
      turns: props.turns,
      step: async (turn) => {
        const expected = results + 1
        child.stdin.write(
          `${JSON.stringify({ type: 'user', message: { role: 'user', content: `Turn ${turn + 1}.` } })}\n`,
        )
        await waitFor({
          check: async () => results >= expected,
          label: `result ${expected}`,
        })
      },
    })
    return { turnsMs, processesStarted: 1 }
  } finally {
    child.stdin.end()
    child.kill()
  }
}

/** Agent Center's conversation runner, from `send` until the reply is saved and the turn settles. */
async function runConversation(props: {
  command: string
  spawnLog: string
  turns: number
}) {
  const fixture = await createTempRepository()
  const previous = process.env.AC_CLAUDE_COMMAND
  process.env.AC_CLAUDE_COMMAND = props.command
  const runner = createConversationRunner({ root: fixture.root })
  try {
    await connectClaudeProvider({ root: fixture.root, account: 'project' })
    const conversation = await createAgentConversation({
      root: fixture.root,
      input: { typeId: 'task', title: 'Baseline', modelId: MODEL, effort: 'low' },
    })
    const before = await countSpawns({ spawnLog: props.spawnLog })
    const turnsMs = await timeTurns({
      turns: props.turns,
      step: async (turn) => {
        await runner.send({
          conversationId: conversation.id,
          message: `Turn ${turn + 1}.`,
        })
        await waitFor({
          label: `conversation reply ${turn + 1}`,
          check: async () =>
            (
              await getAgentConversation({ root: fixture.root, id: conversation.id })
            ).messages.filter(
              (message) => message.role === 'agent' || message.role === 'error',
            ).length >=
              turn + 1 &&
            !(await runner.inspect({ conversationId: conversation.id })).busy,
        })
      },
    })
    const errors = (
      await getAgentConversation({ root: fixture.root, id: conversation.id })
    ).messages.filter((message) => message.role === 'error')
    if (errors.length)
      throw new Error(
        `Conversation failed: ${errors.map((item) => item.text).join(' | ')}`,
      )
    return {
      turnsMs,
      processesStarted: (await countSpawns({ spawnLog: props.spawnLog })) - before,
    }
  } finally {
    runner.close()
    if (previous === undefined) delete process.env.AC_CLAUDE_COMMAND
    else process.env.AC_CLAUDE_COMMAND = previous
    await fixture.cleanup()
  }
}

/**
 * Agent Center's feature agent. Between turns a decision draft is proposed, as
 * happens while a feature is planned, so the feature briefing changes.
 */
async function runFeatureAgent(props: {
  command: string
  spawnLog: string
  turns: number
}) {
  const fixture = await createTempRepository()
  const previous = process.env.AC_CLAUDE_COMMAND
  process.env.AC_CLAUDE_COMMAND = props.command
  const runner = createAgentRunner({ root: fixture.root })
  try {
    await connectClaudeProvider({ root: fixture.root, account: 'project' })
    const created = await createFeatureAgent({
      root: fixture.root,
      featureId: fixture.featureId,
      input: { name: 'Baseline agent', modelId: MODEL },
    })
    const agent = created.agents.find((candidate) => candidate.name === 'Baseline agent')
    if (!agent) throw new Error('The baseline feature agent was not created.')
    const inspect = () =>
      runner.inspectFeature({ featureId: fixture.featureId, agentId: agent.id })
    const replies = async (): Promise<number> =>
      JSON.stringify((await inspect()).history ?? {}).split('"type":"agentMessage"')
        .length - 1
    const before = await countSpawns({ spawnLog: props.spawnLog })
    const turnsMs = await timeTurns({
      turns: props.turns,
      step: async (turn) => {
        if (turn > 0) {
          const bundle = await loadFeatureBundle({
            root: fixture.root,
            featureId: fixture.featureId,
          })
          await mutateFeatureState({
            featureId: fixture.featureId,
            stateFile: fixture.stateFile,
            mutate: (state) => {
              const result = proposeDecisionDraft({
                feature: bundle.feature,
                state,
                input: {
                  title: `Baseline decision ${turn}`,
                  context: 'Measures what a changed briefing costs.',
                  decision: `Option ${turn}`,
                  alternatives: [],
                  rationale: 'Baseline harness.',
                  tradeoffs: [],
                  affectedRequirementIds: [],
                  affectedTaskIds: [],
                  sources: [`features/${fixture.featureId}/feature.ts`],
                },
                author: { type: 'agent', id: 'Baseline', agentId: agent.id },
                planVersion: bundle.planVersion,
                now: new Date().toISOString(),
              })
              return { state: result.state, result: result.draft }
            },
          })
        }
        await runner.sendFeature({
          featureId: fixture.featureId,
          agentId: agent.id,
          message: `Turn ${turn + 1}.`,
        })
        await waitFor({
          label: `feature agent reply ${turn + 1}`,
          describe: async () => JSON.stringify(await inspect()).slice(0, 1500),
          check: async () => (await replies()) >= turn + 1 && !(await inspect()).busy,
        })
      },
    })
    const inspected = await inspect()
    if (inspected.runtimeError)
      throw new Error(`Feature agent failed: ${inspected.runtimeError}`)
    return {
      turnsMs,
      processesStarted: (await countSpawns({ spawnLog: props.spawnLog })) - before,
    }
  } finally {
    runner.close()
    if (previous === undefined) delete process.env.AC_CLAUDE_COMMAND
    else process.env.AC_CLAUDE_COMMAND = previous
    await fixture.cleanup()
  }
}

async function main(): Promise<void> {
  const turns = Number(readFlag({ name: 'turns', fallback: '5' }))
  const latencyMs = Number(readFlag({ name: 'latency', fallback: '0' }))
  const out = readFlag({ name: 'out', fallback: '' })
  const realClaude =
    process.env.BASELINE_CLAUDE ??
    execFileSync('which', ['claude'], { encoding: 'utf8' }).trim()
  const version = execFileSync(realClaude, ['--version'], { encoding: 'utf8' }).trim()
  const workspace = await mkdtemp(join(tmpdir(), 'ac-baseline-'))
  const configDir = join(workspace, 'claude-config')
  const spawnLog = join(workspace, 'spawns.log')
  await mkdir(configDir, { recursive: true })
  const mock = createMockAnthropicServer({ latencyMs })
  const { url } = await mock.start()
  const { command } = await writeClaudeWrapper({
    directory: workspace,
    realClaude,
    apiUrl: url,
    configDir,
    spawnLog,
  })
  const cliEnv: NodeJS.ProcessEnv = {
    ...process.env,
    ANTHROPIC_BASE_URL: url,
    ANTHROPIC_AUTH_TOKEN: 'baseline',
    CLAUDE_CONFIG_DIR: configDir,
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
  }
  delete cliEnv.ANTHROPIC_API_KEY

  const scenarios: [
    string,
    () => Promise<{ turnsMs: number[]; processesStarted: number }>,
  ][] = [
    [
      'cli: process per turn',
      () => runCliPerTurn({ realClaude, env: cliEnv, cwd: workspace, turns }),
    ],
    [
      'cli: one process',
      () => runCliPersistent({ realClaude, env: cliEnv, cwd: workspace, turns }),
    ],
    ['agent center: conversation', () => runConversation({ command, spawnLog, turns })],
    ['agent center: feature agent', () => runFeatureAgent({ command, spawnLog, turns })],
  ]
  const results: ScenarioResult[] = []
  try {
    await scenarios.reduce(
      (previous, [scenario, run]) =>
        previous.then(async () => {
          const first = mock.requests.length
          const result = await run()
          const requests = mock.requests
            .slice(first)
            .filter((request) => request.model === MODEL)
          results.push({
            scenario,
            ...result,
            prefix: checkPromptPrefix({ requests }).report,
          })
        }),
      Promise.resolve(),
    )
  } finally {
    await mock.close()
    await rm(workspace, { recursive: true, force: true })
  }

  const rows = results.map((result) => {
    const later = result.turnsMs.slice(1)
    return `| ${result.scenario} | ${result.turnsMs[0]} | ${median({ values: later })} | ${result.processesStarted} | ${result.prefix.cacheable}/${Math.max(0, result.prefix.requests - 1)} | ${result.prefix.systemChanged} |`
  })
  process.stdout.write(
    [
      `Claude Code ${version}, ${turns} turns, mock latency ${latencyMs} ms`,
      '',
      '| Scenario | First turn ms | Later turns, median ms | Processes started | Requests extending the previous | System prompt changes |',
      '|---|---|---|---|---|---|',
      ...rows,
      '',
    ].join('\n'),
  )
  if (out)
    await writeFile(out, JSON.stringify({ version, turns, latencyMs, results }, null, 2))
  if (process.env.BASELINE_DUMP)
    await writeFile(process.env.BASELINE_DUMP, JSON.stringify(mock.requests))
}

void main().catch((error: unknown) => {
  process.stderr.write(
    `${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
  )
  process.exit(1)
})
