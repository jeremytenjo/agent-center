#!/usr/bin/env node
// A stand-in Claude Code CLI for the end-to-end tests. It speaks the CLI's
// stream-json protocol and stays alive across turns, like the real one does
// with `--input-format stream-json`. A message that is JSON of the form
// {"calls":[{"tool":"browser_tabs","args":{...}}]} runs those tools through
// the Agent Center browser MCP server named in --mcp-config, and the reply
// holds their results as JSON. Any other message gets "Fake Claude received:
// <message>", after a delay when it is "wait:<ms>". "edit:<path>" writes that
// file in the working directory, the way an agent edits a project file, and
// "link:<url>" answers with a Markdown link to the URL. "plan:<ms>" at the end
// of the message works through a three-step TodoWrite checklist, one step every <ms>. A call
// may name another MCP server with "server" (for example "agent-center-handoffs"). A
// message with Agent Center handoff instructions reads the assignment and submits a
// completed report through the handoff tools, like a well-behaved implementation agent.
// Instructions holding "ask-manager:<question>" (to the end of that line) ask the
// Manager through handoff_request_clarification and end the turn instead; the
// Manager's clarification answer then gets the report, in the same run.
// Instructions holding "native-question:<question>" ask it the way the DSH
// question bridge does: a question-<id>.json in AC_QUESTION_DIR, then the
// turn waits for answer-<id>.json before it reports with the answer.
// Every turn is appended to FAKE_CLAUDE_RECORD.
import { randomUUID } from 'node:crypto'
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { createInterface } from 'node:readline'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'

const args = process.argv.slice(2)
if (args[0] === 'auth' && args[1] === 'status') {
  // FAKE_CLAUDE_AUTH_SCRIPT is a comma list of "in" and "fail" answers that
  // repeats, so a test can make every other status probe go unanswered.
  const script = (process.env.FAKE_CLAUDE_AUTH_SCRIPT || 'in').split(',')
  let step = 'in'
  if (process.env.FAKE_CLAUDE_AUTH_LOG) {
    appendFileSync(process.env.FAKE_CLAUDE_AUTH_LOG, 'x')
    const calls = readFileSync(process.env.FAKE_CLAUDE_AUTH_LOG, 'utf8').length
    step = script[(calls - 1) % script.length]
  }
  if (step === 'fail') {
    console.error('Claude Code status unavailable.')
    process.exit(1)
  }
  console.log(
    JSON.stringify({ loggedIn: true, email: 'e2e@example.com', subscriptionType: 'max' }),
  )
  process.exit(0)
}

const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined)
const session = flag('--resume') ?? `e2e-session-${process.pid}`
const emit = (value) => console.log(JSON.stringify({ session_id: session, ...value }))
const sdk = (path) =>
  import(
    pathToFileURL(join(process.env.FAKE_CLAUDE_SDK_DIR ?? '', 'dist', 'esm', path)).href
  )

const clients = new Map()
/** One MCP client per server and process, so tools keep their state across turns. */
const connect = async (name = 'agent-center-browser') => {
  if (clients.has(name)) return clients.get(name)
  const config = JSON.parse(readFileSync(flag('--mcp-config') ?? '', 'utf8'))
  const server = config.mcpServers[name]
  if (!server) throw new Error(`No ${name} server in --mcp-config.`)
  const { Client } = await sdk('client/index.js')
  const { StdioClientTransport } = await sdk('client/stdio.js')
  const client = new Client({ name: 'fake-claude', version: '0.0.0' })
  await client.connect(
    new StdioClientTransport({
      command: server.command,
      args: server.args,
      env: { ...process.env, ...server.env },
    }),
  )
  clients.set(name, client)
  return client
}

const runCalls = async (calls) => {
  const results = []
  for (const call of calls) {
    const client = await connect(call.server)
    const result = await client.callTool({ name: call.tool, arguments: call.args ?? {} })
    results.push({
      tool: call.tool,
      isError: Boolean(result.isError),
      text: result.content
        .filter((item) => item.type === 'text')
        .map((item) => item.text)
        .join('\n'),
    })
  }
  return results
}

const PLAN_STEPS = [
  ['Inspect the code', 'Inspecting the code'],
  ['Edit the runner', 'Editing the runner'],
  ['Run the tests', 'Running the tests'],
]

/** Emits TodoWrite updates the way Claude Code does: the whole list each time. */
const runPlan = async (stepMs) => {
  for (let current = 0; current <= PLAN_STEPS.length; current++) {
    const id = `todo-${process.pid}-${Date.now()}-${current}`
    const todos = PLAN_STEPS.map(([content, activeForm], index) => ({
      content,
      activeForm,
      status:
        index < current ? 'completed' : index === current ? 'in_progress' : 'pending',
    }))
    emit({
      type: 'assistant',
      message: {
        content: [{ type: 'tool_use', id, name: 'TodoWrite', input: { todos } }],
      },
    })
    emit({
      type: 'user',
      message: {
        content: [{ type: 'tool_result', tool_use_id: id, content: 'Todos updated' }],
      },
    })
    if (current < PLAN_STEPS.length)
      await new Promise((resolve) => setTimeout(resolve, stepMs))
  }
}

const HANDOFF_REPORT = {
  outcome: 'completed',
  summary: 'Fake Claude implemented the handoff.',
  acceptanceCriteria: [],
  tests: [{ command: 'npm run test', result: 'not_run', details: 'Fake provider.' }],
}

/** Asks like the DSH question bridge and returns the answer that comes back. */
const askNative = async (question) => {
  const directory = process.env.AC_QUESTION_DIR
  if (!directory) throw new Error('No AC_QUESTION_DIR for a native question.')
  const id = randomUUID()
  const questionFile = join(directory, `question-${id}.json`)
  const answerFile = join(directory, `answer-${id}.json`)
  writeFileSync(
    questionFile,
    JSON.stringify({
      id,
      questions: [
        {
          id: 'native',
          question,
          options: [{ label: 'Yes' }, { label: 'No' }],
        },
      ],
      createdAt: new Date().toISOString(),
    }),
  )
  try {
    for (;;) {
      if (existsSync(answerFile)) return JSON.parse(readFileSync(answerFile, 'utf8'))
      await new Promise((resolve) => setTimeout(resolve, 150))
    }
  } finally {
    for (const file of [answerFile, questionFile])
      try {
        unlinkSync(file)
      } catch {
        /* Already gone. */
      }
  }
}

const turn = async (input) => {
  let script
  try {
    script = JSON.parse(input)
  } catch {
    script = undefined
  }
  const askManager = /ask-manager:(.+)$/m.exec(input)
  const native = /native-question:(.+)$/m.exec(input)
  if (input.includes('Agent Center handoff instructions') && native) {
    const answer = await askNative(native[1].trim())
    script = {
      calls: [
        { server: 'agent-center-handoffs', tool: 'handoff_get_assignment' },
        {
          server: 'agent-center-handoffs',
          tool: 'handoff_submit_report',
          args: {
            report: {
              ...HANDOFF_REPORT,
              summary: `Fake Claude asked natively and got: ${JSON.stringify(answer)}`,
            },
          },
        },
      ],
    }
  } else if (input.includes('Agent Center handoff instructions') && askManager)
    script = {
      calls: [
        {
          server: 'agent-center-handoffs',
          tool: 'handoff_request_clarification',
          args: { question: askManager[1].trim() },
        },
      ],
    }
  else if (
    input.includes('Agent Center handoff instructions') ||
    input.includes('Agent Center clarification answer from the Manager')
  )
    script = {
      calls: [
        { server: 'agent-center-handoffs', tool: 'handoff_get_assignment' },
        {
          server: 'agent-center-handoffs',
          tool: 'handoff_submit_report',
          args: { report: HANDOFF_REPORT },
        },
      ],
    }
  // "wait:<ms>" keeps the turn busy, so a test can stop it mid-turn.
  const wait = /^wait:(\d+)$/.exec(input.trim())
  if (wait) await new Promise((resolve) => setTimeout(resolve, Number(wait[1])))
  const edit = /^edit:(.+)$/.exec(input.trim())
  if (edit) {
    mkdirSync(dirname(join(process.cwd(), edit[1])), { recursive: true })
    writeFileSync(join(process.cwd(), edit[1]), `edited by fake claude\n`)
  }
  const link = /^link:(\S+)$/.exec(input.trim())
  // Feature chats send the briefing first, so the script word ends the input.
  const plan = /(?:^|\s)plan:(\d+)$/.exec(input.trim())
  if (plan) {
    emit({ type: 'system', subtype: 'init' })
    await runPlan(Number(plan[1]))
  }
  const reply = Array.isArray(script?.calls)
    ? JSON.stringify({ pid: process.pid, results: await runCalls(script.calls) })
    : edit
      ? `Edited ${edit[1]}.`
      : link
        ? `Open [the test site](${link[1]}) to check it.`
        : plan
          ? 'Plan finished.'
          : `Fake Claude received: ${input.trim()}`
  if (process.env.FAKE_CLAUDE_RECORD)
    appendFileSync(
      process.env.FAKE_CLAUDE_RECORD,
      `${JSON.stringify({ pid: process.pid, args, input })}\n`,
    )
  // `--output-format json` (one-shot calls such as commit messages) prints one
  // result object instead of the stream.
  if (flag('--output-format') !== 'json') {
    if (!plan) emit({ type: 'system', subtype: 'init' })
    emit({ type: 'assistant', message: { content: [{ type: 'text', text: reply }] } })
  }
  emit({ type: 'result', subtype: 'success', is_error: false, result: reply })
}

let queue = Promise.resolve()
const enqueue = (input) => {
  queue = queue.then(() =>
    turn(input).catch((error) => {
      emit({
        type: 'result',
        subtype: 'error',
        is_error: true,
        result: String(error?.message ?? error),
      })
    }),
  )
}

if (args.includes('--input-format')) {
  createInterface({ input: process.stdin }).on('line', (line) => {
    if (!line.trim()) return
    const content = JSON.parse(line).message.content
    enqueue(
      typeof content === 'string'
        ? content
        : content.map((block) => block.text ?? '').join(''),
    )
  })
} else {
  let input = ''
  process.stdin.on('data', (chunk) => {
    input += chunk
  })
  process.stdin.on('end', () => {
    enqueue(input.trim())
    void queue.then(() => process.exit(0))
  })
}
