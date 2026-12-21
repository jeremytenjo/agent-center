#!/usr/bin/env node
// A stand-in Claude Code CLI for post videos. It speaks the CLI's stream-json
// protocol like tests/helpers/fakeClaude.mjs, but answers with scripted, natural
// replies from DEMO_CLAUDE_REPLIES: a JSON array of { match, reply, title }.
// The first entry whose `match` the message contains answers it; the naming
// call ("Name this conversation ...") answers with that entry's `title`.
import { createInterface } from 'node:readline'

const args = process.argv.slice(2)
if (args[0] === 'auth' && args[1] === 'status') {
  console.log(
    JSON.stringify({
      loggedIn: true,
      email: 'demo@example.com',
      subscriptionType: 'max',
    }),
  )
  process.exit(0)
}

const replies = JSON.parse(process.env.DEMO_CLAUDE_REPLIES || '[]')
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined)
const session = flag('--resume') ?? `demo-session-${process.pid}`
const emit = (value) => console.log(JSON.stringify({ session_id: session, ...value }))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const answer = (input) => {
  const naming = input.startsWith('Name this conversation')
  const entry = replies.find((candidate) => input.includes(candidate.match))
  if (naming)
    return entry?.title ?? input.split('\n').at(-1).split(' ').slice(0, 4).join(' ')
  return entry?.reply ?? 'Done.'
}

const turn = async (input) => {
  const reply = answer(input)
  if (flag('--output-format') !== 'json') {
    emit({ type: 'system', subtype: 'init' })
    await sleep(Number(process.env.DEMO_CLAUDE_DELAY_MS ?? 900))
    emit({ type: 'assistant', message: { content: [{ type: 'text', text: reply }] } })
  }
  emit({ type: 'result', subtype: 'success', is_error: false, result: reply })
}

let queue = Promise.resolve()
const enqueue = (input) => {
  queue = queue.then(() => turn(input))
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
