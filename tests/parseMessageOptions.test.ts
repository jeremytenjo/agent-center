import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import test from 'node:test'

import {
  formatOptionSelectionReply,
  parseMessageOptions,
  parseRecommendedOption,
} from '../src/modules/conversations/lib/parseMessageOptions/parseMessageOptions'
import { MessageOptionsCard } from '../src/modules/conversations/ui/ConversationMessage/MessageOptionsCard/MessageOptionsCard'
import {
  ConversationThread,
  groupConversationItems,
} from '../src/modules/conversations/ui/ConversationThread/ConversationThread'

test('parseMessageOptions parses bracketed numbered options with Recommended tag', () => {
  const text = [
    'Storm Battle already has a working Server Authority vehicle simulation (boost, tornado wind, and 27 engine tests). How do you want to use the Roblox Studio Racing Template?',
    '',
    "- [1] (Recommended) Keep our M1 Server Authority simulation and bring in the Racing Template's car model/visuals and handling feel",
    "- [2] Replace our M1 vehicle physics with the Racing Template's chassis controller (adapted for Server Authority, boost, and tornado wind)",
    '- [3] Open the Racing Template in Studio as a separate prototype first to inspect/test it before changing Storm Battle',
  ].join('\n')

  const { options } = parseMessageOptions({ text })
  assert.ok(options)
  assert.equal(
    options.prompt,
    'How do you want to use the Roblox Studio Racing Template?',
  )
  assert.equal(
    options.subtitle,
    'Storm Battle already has a working Server Authority vehicle simulation (boost, tornado wind, and 27 engine tests).',
  )
  assert.equal(options.options.length, 3)
  assert.equal(options.options[0].marker, '1')
  assert.equal(options.options[0].recommended, true)
  assert.match(options.options[0].label, /^Keep our M1 Server Authority simulation/)
  assert.equal(options.options[1].recommended, false)
  assert.equal(options.options[2].marker, '3')
})

test('parseMessageOptions splits bold option titles from descriptions', () => {
  const text = [
    'How should we integrate the Racing Template?',
    '',
    '1. **Keep existing vehicle simulation** — Import the Racing Template visuals while preserving M1 physics. (Recommended)',
    '2. **Replace vehicle physics** — Adopt the chassis controller and adapt it for boost.',
  ].join('\n')

  const { options } = parseMessageOptions({ text })
  assert.ok(options)
  assert.equal(options.prompt, 'How should we integrate the Racing Template?')
  assert.equal(options.options[0].label, 'Keep existing vehicle simulation')
  assert.equal(
    options.options[0].description,
    'Import the Racing Template visuals while preserving M1 physics.',
  )
  assert.equal(options.options[0].recommended, true)
  assert.equal(options.options[1].label, 'Replace vehicle physics')
  assert.equal(options.options[1].recommended, false)
})

test('parseMessageOptions ignores plain numbered summaries without a question cue', () => {
  const text = [
    'I finished the refactor with these changes:',
    '',
    '1. Renamed the helper module.',
    '2. Updated the unit tests.',
    '3. Verified the build passes.',
  ].join('\n')

  const { options } = parseMessageOptions({ text })
  assert.equal(options, null)
})

test('parseMessageOptions ignores lists inside fenced code blocks', () => {
  const text = [
    'Which snippet looks right?',
    '',
    '```markdown',
    '- [1] First',
    '- [2] Second',
    '```',
  ].join('\n')

  const { options } = parseMessageOptions({ text })
  assert.equal(options, null)
})

test('parseRecommendedOption strips prefix or suffix markers', () => {
  assert.deepEqual(parseRecommendedOption({ text: '(Recommended) Keep existing' }), {
    label: 'Keep existing',
    recommended: true,
  })
  assert.deepEqual(parseRecommendedOption({ text: 'Keep existing (Recommended)' }), {
    label: 'Keep existing',
    recommended: true,
  })
  assert.deepEqual(parseRecommendedOption({ text: 'Keep existing' }), {
    label: 'Keep existing',
    recommended: false,
  })
})

test('formatOptionSelectionReply formats single, multiple, and custom selections', () => {
  const parsed = parseMessageOptions({
    text: 'Pick options?\n- [1] Alpha\n- [2] Beta',
  }).options!

  assert.equal(
    formatOptionSelectionReply({ selected: [parsed.options[0]] }).text,
    '[1] Alpha',
  )
  assert.equal(
    formatOptionSelectionReply({
      selected: [parsed.options[0], parsed.options[1]],
      customText: 'Also add tests',
    }).text,
    '- [1] Alpha\n- [2] Beta\n- Other: Also add tests',
  )
  assert.equal(
    formatOptionSelectionReply({ selected: [], customText: 'Custom path' }).text,
    'Custom path',
  )
})

test('ConversationThread renders MessageOptionsCard only on the latest idle agent message', () => {
  const promptText = [
    'How should we proceed?',
    '',
    '- [1] (Recommended) Keep existing',
    '- [2] Rewrite it',
  ].join('\n')

  const activeMarkup = renderToStaticMarkup(
    createElement(ConversationThread, {
      compact: true,
      groups: groupConversationItems([
        { id: 'm1', type: 'agentMessage', text: promptText },
      ]),
      actions: { onSendReply: () => undefined },
    }),
  )
  assert.match(activeMarkup, /data-message-options-card=""/)
  assert.match(activeMarkup, /Recommended/)
  assert.match(activeMarkup, /Continue/)
  assert.match(activeMarkup, /Other/)

  // Once the user has replied after it, the earlier agent message stays plain text.
  const answeredMarkup = renderToStaticMarkup(
    createElement(ConversationThread, {
      compact: true,
      groups: groupConversationItems([
        { id: 'm1', type: 'agentMessage', text: promptText },
        { id: 'm2', type: 'userMessage', text: '[1] Keep existing' },
      ]),
      actions: { onSendReply: () => undefined },
    }),
  )
  assert.doesNotMatch(answeredMarkup, /data-message-options-card=""/)

  // Direct MessageOptionsCard rendering check
  const direct = renderToStaticMarkup(
    createElement(MessageOptionsCard, {
      parsed: parseMessageOptions({ text: promptText }).options!,
      onSubmit: () => undefined,
    }),
  )
  assert.match(direct, /role="checkbox"/)
  assert.match(direct, /Select one or more options/)
})
