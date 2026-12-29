import { afterEach, expect, test } from 'vitest'
import type { Terminal } from '@xterm/xterm'

import {
  clearNpmScriptRuns,
  getNpmScriptRun,
  startNpmScriptRun,
} from '../../src/modules/workspace/lib/npmScriptRuns/npmScriptRuns'
import {
  handleTerminalMessage,
  type TerminalSession,
} from '../../src/modules/workspace/ui/WorkspaceTerminal/utils/handleTerminalMessage/handleTerminalMessage'

function createSession(props: {
  sessionKey: string
  workspaceId: string
  script?: string
}): TerminalSession {
  return {
    props: { sessionKey: props.sessionKey, script: props.script },
    workspaceId: props.workspaceId,
    sessionId: `${props.workspaceId}:${props.sessionKey}`,
    terminal: { cols: 80, write: () => {} } as unknown as Terminal,
    state: {
      disposed: false,
      reattached: false,
      awaitingReattachProcess: false,
      outputBuffer: '',
      ranProcess: false,
    },
    setError: () => {},
    setTerminated: () => {},
    onProcessChange: () => {},
    fail: () => {},
    scheduleCommand: () => {},
    publishPreviewOutput: () => {},
  }
}

afterEach(() => {
  clearNpmScriptRuns()
})

test('reattaching to an idle script terminal does not mark the script as running and clears stale runs', () => {
  const session = createSession({
    sessionKey: 'panel-reinstall',
    workspaceId: 'main',
    script: 'reinstall',
  })
  startNpmScriptRun({
    script: 'reinstall',
    panelId: 'panel-reinstall',
    workspaceId: 'main',
    startedAt: 1,
  })

  handleTerminalMessage({
    session,
    message: { type: 'session', reattached: true },
  })
  expect(session.state.awaitingReattachProcess).toBe(true)

  // Server reports the shell is idle at its prompt.
  handleTerminalMessage({
    session,
    message: { type: 'process', title: null, longRunning: false },
  })
  expect(getNpmScriptRun('reinstall', 'main')).toBeUndefined()
  expect(session.state.awaitingReattachProcess).toBe(false)

  // Running an unrelated command later in the same tab does not re-mark the script as running.
  handleTerminalMessage({
    session,
    message: { type: 'process', title: 'vim', longRunning: false },
  })
  expect(getNpmScriptRun('reinstall', 'main')).toBeUndefined()
})

test('reattaching to a still-running script terminal marks it running and clears when idle', () => {
  const session = createSession({
    sessionKey: 'panel-dev',
    workspaceId: 'main',
    script: 'dev',
  })

  handleTerminalMessage({
    session,
    message: { type: 'session', reattached: true },
  })
  expect(getNpmScriptRun('dev', 'main')).toBeUndefined()

  handleTerminalMessage({
    session,
    message: { type: 'process', title: 'npm run dev', longRunning: true },
  })
  expect(getNpmScriptRun('dev', 'main')?.panelId).toBe('panel-dev')

  handleTerminalMessage({
    session,
    message: { type: 'process', title: null, longRunning: false },
  })
  expect(getNpmScriptRun('dev', 'main')).toBeUndefined()
})
