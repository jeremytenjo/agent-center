import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import test from 'node:test'

import { ProviderSetupSteps } from '../src/modules/projectSetup/ui/ProjectSetup/ProviderSetupSteps/ProviderSetupSteps'
import { SetupStepCard } from '../src/modules/projectSetup/ui/ProjectSetup/SetupStepCard/SetupStepCard'
import { matchSetupOption } from '../src/modules/projectSetup/lib/projectSetup/matchSetupOption'

const ways = [
  { id: 'subscription', label: 'A subscription' },
  { id: 'api-key', label: 'An API key' },
  { id: 'agent-cli', label: 'An agent CLI' },
]
const git = [
  { id: 'init', label: 'Initialize Git' },
  { id: 'later', label: 'Not now' },
]

test('typed answers pick an option by part of its name or its number', () => {
  assert.equal(matchSetupOption({ text: 'subscription', options: ways }), 'subscription')
  assert.equal(matchSetupOption({ text: 'Subscription.', options: ways }), 'subscription')
  assert.equal(matchSetupOption({ text: 'api key', options: ways }), 'api-key')
  assert.equal(matchSetupOption({ text: 'cli', options: ways }), 'agent-cli')
  assert.equal(matchSetupOption({ text: '2', options: ways }), 'api-key')
  assert.equal(matchSetupOption({ text: 'init', options: git }), 'init')
  assert.equal(matchSetupOption({ text: 'not now', options: git }), 'later')
})

test('text that names no single option is left for an ordinary message', () => {
  assert.equal(matchSetupOption({ text: 'an', options: ways }), null)
  assert.equal(matchSetupOption({ text: 'what is git?', options: git }), null)
  assert.equal(matchSetupOption({ text: '9', options: git }), null)
  assert.equal(matchSetupOption({ text: '   ', options: git }), null)
})

test('a setup card shows every option with its number and the recommended one', () => {
  const html = renderToStaticMarkup(
    createElement(SetupStepCard, {
      question: 'Set up Git for this folder?',
      options: [{ ...git[0]!, recommended: true }, git[1]!],
      onPick: () => undefined,
      onBack: () => undefined,
    }),
  )
  assert.match(html, /Set up Git for this folder\?/)
  assert.match(html, /Agent Center asks/)
  assert.match(html, /aria-keyshortcuts="1"/)
  assert.match(html, /aria-keyshortcuts="2"/)
  assert.equal((html.match(/Recommended/g) ?? []).length, 1)
  assert.match(html, />Back</)
  // A pick is made by the option itself: there is no separate Send.
  assert.doesNotMatch(html, />Send</)
})

test('connecting a provider starts with how the person pays, subscription first', () => {
  const html = renderToStaticMarkup(
    createElement(ProviderSetupSteps, {
      onChanged: () => undefined,
      onConnected: () => undefined,
    }),
  )
  assert.match(html, /How should your agents run\?/)
  const order = ['A subscription', 'An API key', 'An agent CLI'].map((label) =>
    html.indexOf(label),
  )
  assert.ok(order.every((at) => at > 0))
  assert.deepEqual(
    [...order].sort((a, b) => a - b),
    order,
  )
  assert.ok(html.indexOf('Recommended') < order[1]!)
})
