import assert from 'node:assert/strict'
import { Children, createElement, isValidElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import test from 'node:test'

import { SetupProgress } from '../src/components/ProjectSetup/SetupProgress/SetupProgress'
import type { ProjectSetupIssue } from '../src/lib/projectSetup/projectSetup'

const issues: ProjectSetupIssue[] = [
  { id: 'config', title: 'No agent-center.config.ts', detail: 'Add a config.' },
]

const render = (props: {
  providerReady: boolean
  canSend: boolean
  issues?: ProjectSetupIssue[]
}): string =>
  renderToStaticMarkup(
    createElement(SetupProgress, { issues, ...props, onStart: () => undefined }),
  )

test('setup actions appear only for incomplete checks after the provider is ready', () => {
  const withoutProvider = render({ providerReady: false, canSend: false })
  assert.doesNotMatch(withoutProvider, /Start Project configuration/)
  const ready = render({ providerReady: true, canSend: true })
  assert.match(ready, /2 of 3 complete/)
  assert.match(ready, /AI provider/)
  assert.match(ready, /aria-label="Start Project configuration"/)
  assert.doesNotMatch(ready, /Dev command/)
  assert.doesNotMatch(ready, /aria-label="Start Git repository"/)
  assert.doesNotMatch(ready, /disabled=""/)
})

test('the AI provider is its own setup step', () => {
  const missing = render({ providerReady: false, canSend: false })
  assert.match(missing, /1 of 3 complete/)
  assert.match(missing, /AI provider/)
  assert.match(missing, /Incomplete/)
  assert.doesNotMatch(missing, /Start AI provider/)
  const ready = render({ providerReady: true, canSend: false })
  assert.match(ready, /2 of 3 complete/)
  assert.doesNotMatch(ready, /Start AI provider/)
})

test('setup actions are disabled while the conversation cannot send', () => {
  const busy = render({ providerReady: true, canSend: false })
  assert.equal((busy.match(/disabled=""/g) ?? []).length, 1)
})

test('the checklist can reach 100% without a dev command', () => {
  const complete = render({ issues: [], providerReady: true, canSend: true })
  assert.match(complete, /aria-valuetext="3 of 3 complete"/)
  assert.match(complete, /aria-valuenow="100"/)
  assert.doesNotMatch(complete, /Incomplete/)
})

test('the configuration action sends a setup request with an optional dev command', () => {
  const sent: string[] = []
  const tree = SetupProgress({
    issues,
    providerReady: true,
    canSend: true,
    onStart: (message) => sent.push(message),
  })
  const visit = (node: unknown): void => {
    if (!isValidElement<{ children?: React.ReactNode; onClick?: () => void }>(node))
      return
    node.props.onClick?.()
    Children.forEach(node.props.children, visit)
  }
  visit(tree)
  assert.equal(sent.length, 1)
  assert.match(sent[0], /agent-center\.config\.ts/)
  assert.match(sent[0], /A dev command is optional/)
})
