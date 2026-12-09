import assert from 'node:assert/strict'
import test from 'node:test'

import {
  COMMAND_SETTLE_MS,
  noteCommandOutput,
  resolveCommand,
  startCommand,
  type PendingCommand,
} from '../src/server/terminalPlugin/commandCompletion/commandCompletion'

const accept = (props: { command: PendingCommand; data: string; now: number }) =>
  noteCommandOutput(props)

test('only a whole command line sent in one piece is tracked', () => {
  assert.equal(startCommand({ data: 'n', now: 0 }), null)
  assert.equal(startCommand({ data: '\r', now: 0 }), null)
  assert.equal(startCommand({ data: '   \r', now: 0 }), null)
  assert.equal(startCommand({ data: 'npm run greet\r', now: 5 })?.word, 'npm')
})

test('a short script that ends between process checks is reported finished', () => {
  let command = startCommand({ data: 'npm run greet\r', now: 0 })!
  // The prompt alone, with line breaks, does not count as running the command.
  ;({ command } = accept({
    command,
    data: '\u001b[32m~/project\u001b[0m\r\n❯ ',
    now: 10,
  }))
  assert.equal(command.acceptedAt, undefined)
  // The echo arrives with colour codes splitting nothing inside the word.
  const echoed = accept({
    command,
    data: '\u001b[1m\u001b[32mnpm\u001b[0m run greet\r\n> greet\r\nhello\r\n',
    now: 20,
  })
  assert.equal(echoed.accepted, true)
  command = echoed.command
  // Too soon after the shell took it: its process may still be starting.
  assert.deepEqual(
    resolveCommand({ command, title: null, now: 20 + COMMAND_SETTLE_MS - 1 }),
    {
      command,
      finished: false,
    },
  )
  assert.deepEqual(
    resolveCommand({ command, title: null, now: 20 + COMMAND_SETTLE_MS }),
    {
      command: null,
      finished: true,
    },
  )
})

test('a command whose process was seen is left to the regular tracking', () => {
  let command = startCommand({ data: 'npm run dev\r', now: 0 })!
  command = accept({ command, data: 'npm run dev\r\n', now: 10 }).command
  const running = resolveCommand({ command, title: 'npm run dev', now: 2_000 })
  assert.equal(running.finished, false)
  assert.equal(running.command?.seen, true)
  // When it ends, the regular tracking already reports the change.
  assert.deepEqual(
    resolveCommand({ command: running.command!, title: null, now: 9_000 }),
    {
      command: null,
      finished: false,
    },
  )
})

test('a command the shell has not read yet is not finished, and is dropped after a while', () => {
  // A shell still loading its startup files has not echoed the typed-ahead line.
  const command = startCommand({ data: 'npm run greet\r', now: 0 })!
  assert.deepEqual(resolveCommand({ command, title: null, now: 5_000 }), {
    command,
    finished: false,
  })
  assert.deepEqual(resolveCommand({ command, title: null, now: 31_000 }), {
    command: null,
    finished: false,
  })
})
