import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  clearTerminalActivity,
  getTerminalActivitySnapshot,
  setTerminalActivity,
  subscribeTerminalActivity,
} from '../src/modules/workspace/lib/terminalActivity/terminalActivity'
import { TerminalTabTitle } from '../src/modules/workspace/ui/WorkspaceTerminal/TerminalTabTitle/TerminalTabTitle'

test('terminal activity publishes changes and clears by workspace panel', () => {
  const published: number[] = []
  const unsubscribe = subscribeTerminalActivity(() => {
    published.push(getTerminalActivitySnapshot().length)
  })
  try {
    setTerminalActivity({
      workspaceId: 'main',
      panelId: 'one',
      title: 'npm run dev',
      longRunning: true,
    })
    setTerminalActivity({
      workspaceId: 'main',
      panelId: 'one',
      title: 'npm run dev',
      longRunning: true,
    })
    setTerminalActivity({
      workspaceId: 'main',
      panelId: 'two',
      title: 'vite',
      longRunning: false,
    })
    clearTerminalActivity({ workspaceId: 'main', panelId: 'one' })
    clearTerminalActivity({ workspaceId: 'main', panelId: 'missing' })
    assert.deepEqual(published, [1, 2, 1])
    assert.deepEqual(getTerminalActivitySnapshot(), [
      {
        workspaceId: 'main',
        panelId: 'two',
        title: 'vite',
        longRunning: false,
      },
    ])
  } finally {
    unsubscribe()
    clearTerminalActivity({ workspaceId: 'main', panelId: 'two' })
  }
})

test('terminal activity can be updated to stop counting a process', () => {
  setTerminalActivity({
    workspaceId: 'worktree',
    panelId: 'one',
    title: 'npm run dev',
    longRunning: true,
  })
  setTerminalActivity({
    workspaceId: 'worktree',
    panelId: 'one',
    title: null,
    longRunning: false,
  })
  assert.deepEqual(getTerminalActivitySnapshot(), [
    {
      workspaceId: 'worktree',
      panelId: 'one',
      title: null,
      longRunning: false,
    },
  ])
  clearTerminalActivity({ workspaceId: 'worktree', panelId: 'one' })
})

test('the terminal tab badges only long-running terminals in the active workspace', () => {
  try {
    setTerminalActivity({
      workspaceId: 'main',
      panelId: 'running',
      title: 'npm run dev',
      longRunning: true,
    })
    setTerminalActivity({
      workspaceId: 'main',
      panelId: 'idle',
      title: null,
      longRunning: false,
    })
    setTerminalActivity({
      workspaceId: 'other',
      panelId: 'other',
      title: 'vite',
      longRunning: true,
    })
    const markup = renderToStaticMarkup(createElement(TerminalTabTitle))
    assert.match(markup, /Terminal/)
    // The leading space separates the count from the label in the tab's text.
    assert.match(markup, /data-slot="badge"[^>]*> 1</)
    assert.match(markup, /1 terminal running a long process/)

    setTerminalActivity({
      workspaceId: 'main',
      panelId: 'running',
      title: null,
      longRunning: false,
    })
    assert.doesNotMatch(
      renderToStaticMarkup(createElement(TerminalTabTitle)),
      /data-slot="badge"/,
    )
  } finally {
    clearTerminalActivity({ workspaceId: 'main', panelId: 'running' })
    clearTerminalActivity({ workspaceId: 'main', panelId: 'idle' })
    clearTerminalActivity({ workspaceId: 'other', panelId: 'other' })
  }
})
