import assert from 'node:assert/strict'
import test from 'node:test'
import {
  stripTerminalAnsi,
  terminalFailureMessage,
} from '../src/modules/workspace/core/terminalFailureMessage/terminalFailureMessage'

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

test('terminalFailureMessage preserves full error message and stack trace', () => {
  const output = [
    '> app@1.0.0 dev',
    'Now using node v24.11.0',
    'TypeError [ERR_INVALID_RETURN_PROPERTY_VALUE]: Expected a string',
    '    at frame1 (a.js:1:1)',
    '    at frame2 (a.js:2:1)',
    '    at frame3 (a.js:3:1)',
    '    at frame4 (a.js:4:1)',
    '    at frame5 (a.js:5:1)',
    '    at frame6 (a.js:6:1)',
    '    at frame7 (a.js:7:1)',
    '    at frame8 (a.js:8:1)',
    '    at frame9 (a.js:9:1)',
  ].join('\n')
  const result = terminalFailureMessage({ output, fallback: 'Terminal session ended.' })
  assert.ok(
    result.startsWith('TypeError [ERR_INVALID_RETURN_PROPERTY_VALUE]: Expected a string'),
  )
  assert.ok(result.includes('    at frame1 (a.js:1:1)'))
  assert.ok(result.includes('    at frame9 (a.js:9:1)'))
})
