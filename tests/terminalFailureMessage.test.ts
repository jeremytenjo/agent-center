import assert from 'node:assert/strict'
import test from 'node:test'
import {
  stripTerminalAnsi,
  terminalFailureMessage,
} from '../src/lib/terminalFailureMessage/terminalFailureMessage'

test('stripTerminalAnsi removes escape sequences', () => {
  assert.equal(stripTerminalAnsi('\u001b[31merror\u001b[0m'), 'error')
})

test('terminalFailureMessage prefers npm error lines', () => {
  const output = [
    '$ npm run dev',
    'npm error Missing script: "dev"',
    'npm error',
    'npm error To see a list of scripts, run:',
    'npm error   npm run',
  ].join('\n')
  assert.equal(
    terminalFailureMessage({ output, fallback: 'Terminal session ended.' }),
  'npm error Missing script: "dev"\nnpm error\nnpm error To see a list of scripts, run:\nnpm error   npm run',
  )
})

test('terminalFailureMessage falls back to exit code', () => {
  assert.equal(
    terminalFailureMessage({ exitCode: 1, fallback: 'Terminal session ended.' }),
    'Shell exited with code 1.',
  )
})