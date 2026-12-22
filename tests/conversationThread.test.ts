import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import test from 'node:test'

import {
  ConversationThread,
  agentPlanFromItems,
  groupConversationItems,
} from '../src/modules/conversations/ui/ConversationThread/ConversationThread'
import { AgentQuestionCard } from '../src/modules/conversations/ui/AgentInteractionCards/AgentInteractionCards'
import { ConversationMessage } from '../src/modules/conversations/ui/ConversationMessage/ConversationMessage'
import { ConversationFileChanges } from '../src/modules/conversations/ui/ConversationFileChanges/ConversationFileChanges'
import {
  OPTIMISTIC_ATTACHMENTS_ONLY_TEXT,
  reconcileOptimisticMessages,
} from '../src/modules/conversations/lib/useOptimisticMessages/useOptimisticMessages'
import type { ConversationItem } from '../src/modules/conversations/lib/useConversation/useConversation'

const actions = { featureId: 'sample-feature', agentId: null }

test('conversation items group tool activity between messages', () => {
  const items: ConversationItem[] = [
    { id: 'u1', type: 'userMessage', text: 'Plan it' },
    { id: 'a1', type: 'commandExecution', command: 'pnpm test' },
    { id: 'a2', type: 'reasoning', summary: 'Thinking about the plan' },
    { id: 'm1', type: 'agentMessage', text: 'Done' },
  ]
  const groups = groupConversationItems(items)
  assert.equal(groups.length, 3)
  assert.deepEqual(groups[0], { item: items[0] })
  assert.ok('activity' in groups[1])
  assert.deepEqual(
    'activity' in groups[1] ? groups[1].activity.map((item) => item.id) : [],
    ['a1', 'a2'],
  )
  assert.deepEqual(groups[2], { item: items[3] })
})

test('file changes group into one summary instead of the activity block', () => {
  const items: ConversationItem[] = [
    { id: 'u1', type: 'userMessage', text: 'Update the parser' },
    { id: 'c1', type: 'commandExecution', command: 'pnpm test' },
    { id: 'f1', type: 'fileChange', changes: [{ path: 'src/parser.ts', diff: '+a' }] },
    { id: 'f2', type: 'fileChange', changes: [{ path: 'src/index.ts', diff: '+b\n-c' }] },
    { id: 'm1', type: 'agentMessage', text: 'Done' },
  ]
  const groups = groupConversationItems(items)
  assert.equal(groups.length, 4)
  assert.ok('activity' in groups[1])
  assert.ok('changes' in groups[2])
  assert.deepEqual(
    'changes' in groups[2] ? groups[2].changes.map((item) => item.id) : [],
    ['f1', 'f2'],
  )
  assert.ok('item' in groups[3])
})

test('optimistic messages stay until the runtime records them', () => {
  const sent = { id: 'o1', text: 'Ship it', baseline: 0 }
  assert.equal(reconcileOptimisticMessages({ messages: [sent], recorded: [] }).length, 1)
  assert.equal(
    reconcileOptimisticMessages({
      messages: [sent],
      recorded: [{ text: 'Ship it please' }],
    }).length,
    0,
  )

  const queued = { id: 'o2', text: 'Second', baseline: 1 }
  assert.equal(
    reconcileOptimisticMessages({ messages: [queued], recorded: [{ text: 'Ship it' }] })
      .length,
    1,
  )
  assert.equal(
    reconcileOptimisticMessages({
      messages: [queued],
      recorded: [{ text: 'Ship it' }, { text: 'Second' }],
    }).length,
    0,
  )

  const filesOnly = {
    id: 'o3',
    text: OPTIMISTIC_ATTACHMENTS_ONLY_TEXT,
    attachments: ['plan.md'],
    baseline: 0,
  }
  assert.equal(
    reconcileOptimisticMessages({
      messages: [filesOnly],
      recorded: [{ text: '', attachments: ['plan.md'] }],
    }).length,
    0,
  )

  const failed = { id: 'o4', text: 'Ship it', baseline: 0, failed: 'Network down' }
  assert.equal(
    reconcileOptimisticMessages({ messages: [failed], recorded: [{ text: 'Ship it' }] })
      .length,
    1,
  )
})

test('both chat surfaces render the same messages and actions', () => {
  const groups = groupConversationItems([
    { id: 'u1', type: 'userMessage', text: 'Build the parser' },
    { id: 'a1', type: 'agentMessage', text: 'Parser built' },
  ])
  const messageActions = {
    ...actions,
    onEditMessage: () => undefined,
    onRetryMessage: () => undefined,
    onRegenerate: () => undefined,
    onDeleteMessage: () => undefined,
  }
  const withChanges = groupConversationItems([
    ...groups.flatMap((group) => ('item' in group ? [group.item] : [])),
    { id: 'f1', type: 'fileChange', changes: [{ path: 'src/parser.ts', diff: '+line' }] },
  ])
  const threadWithChanges = renderToStaticMarkup(
    createElement(ConversationThread, {
      compact: true,
      groups: withChanges,
      actions: messageActions,
    }),
  )
  assert.match(threadWithChanges, /Edited 1 file/)
  assert.match(threadWithChanges, /src\/parser\.ts/)

  const compact = renderToStaticMarkup(
    createElement(ConversationThread, { compact: true, groups, actions: messageActions }),
  )
  const full = renderToStaticMarkup(
    createElement(ConversationThread, {
      compact: false,
      groups,
      actions: messageActions,
    }),
  )
  for (const html of [compact, full]) {
    assert.match(html, /Build the parser/)
    assert.match(html, /Parser built/)
    assert.match(html, /Copy message/)
    assert.match(html, /Retry message/)
    assert.match(html, /Edit message/)
  }
  assert.match(compact, /sr-only">You: </)
  assert.match(full, />You</)
  assert.match(full, />Agent</)
})

test('a failed optimistic message renders its reason and retry action', () => {
  const html = renderToStaticMarkup(
    createElement(ConversationThread, {
      compact: true,
      groups: [],
      actions,
      optimisticMessages: [
        {
          id: 'o1',
          text: 'Queued note',
          baseline: 0,
          failed: 'Network down',
          attachments: ['plan.md'],
        },
      ],
      optimisticActions: { onRetry: () => undefined, onDelete: () => undefined },
    }),
  )
  assert.match(html, /Queued note/)
  assert.match(html, /plan\.md/)
  assert.match(html, /Not sent: Network down/)
  assert.match(html, /Retry/)
})

test('activity, working state, and interaction cards share one thread view', () => {
  const html = renderToStaticMarkup(
    createElement(ConversationThread, {
      compact: false,
      groups: groupConversationItems([
        { id: 'a1', type: 'commandExecution', command: 'pnpm test' },
        { id: 'a2', type: 'webSearch', query: 'vitest' },
      ]),
      actions,
      working: { active: true, progress: 'Reading files' },
    }),
  )
  assert.match(html, /2 activity steps/)
  assert.match(html, /Working…/)
  assert.match(html, /Reading files/)

  const pending = {
    id: 'q1',
    questions: [
      {
        id: 'q1',
        question: 'Which plan?',
        header: 'Plan',
        options: [{ label: 'Plan A', description: 'The small one' }, { label: 'Plan B' }],
      },
      {
        id: 'q2',
        question: 'Which tools?',
        multiSelect: true,
        options: [{ label: 'Lint' }],
      },
    ],
  }
  const question = renderToStaticMarkup(
    createElement(ConversationThread, {
      compact: false,
      groups: [],
      actions,
      question: pending,
    }),
  )
  // The thread names each pending question; the card sits above the composer.
  assert.match(question, /Q1 · Which plan\?/)
  assert.match(question, /Q2 · Which tools\?/)
  assert.doesNotMatch(question, /Send/)

  const card = renderToStaticMarkup(
    createElement(AgentQuestionCard, {
      question: pending,
      busy: false,
      error: null,
      onAnswer: () => undefined,
    }),
  )
  assert.match(card, /Q1 · Which plan\?/)
  assert.match(card, /Plan · Agent asks/)
  assert.match(card, /1 \/ 2/)
  assert.match(card, /role="radio"/)
  assert.match(card, /aria-keyshortcuts="2"/)
  assert.match(card, /The small one/)
  assert.match(card, /type your own answer in the message box below/)
  assert.match(card, />Next</)
  assert.doesNotMatch(card, /textarea/)

  const answered = renderToStaticMarkup(
    createElement(ConversationThread, {
      compact: false,
      groups: groupConversationItems([
        {
          id: 'a1',
          type: 'userMessage',
          text: 'Q1 · Which plan?\nAnswer: Plan A',
          answers: [
            { question: 'Which plan?', answer: 'Plan A' },
            { question: 'Which tools?', answer: '' },
          ],
        },
      ]),
      actions,
    }),
  )
  assert.match(answered, /Answered · Q1 · .*Which plan\?/)
  assert.match(answered, />Plan A</)
  assert.match(answered, /No answer · Q2 · .*Which tools\?/)
  assert.doesNotMatch(answered, /Answer: Plan A/)
})

test('a file change card summarizes the files and collapses the list', () => {
  const files = (count: number): ConversationItem[] =>
    Array.from({ length: count }, (_, index) => ({
      id: `f${index}`,
      type: 'fileChange',
      changes: [{ path: `src/file-${index}.ts`, diff: '+added\n-removed' }],
    }))
  const three = renderToStaticMarkup(
    createElement(ConversationFileChanges, { items: files(3), onOpen: () => undefined }),
  )
  assert.match(three, /Edited 3 files/)
  assert.match(three, /View changes/)
  assert.match(three, /\+3/)
  assert.match(three, /−3/)
  assert.match(three, /src\/file-0\.ts/)
  assert.doesNotMatch(three, /All 3 files/)

  const six = renderToStaticMarkup(
    createElement(ConversationFileChanges, { items: files(6) }),
  )
  assert.match(six, /Edited 6 files/)
  assert.match(six, /All 6 files/)
  assert.match(six, /src\/file-3\.ts/)
  assert.doesNotMatch(six, /src\/file-4\.ts/)
})

test('an empty conversation shows the empty state only without messages', () => {
  const empty = createElement(
    'p',
    null,
    'Send the first message to start this conversation.',
  )
  const blank = renderToStaticMarkup(
    createElement(ConversationThread, { compact: true, groups: [], actions, empty }),
  )
  assert.match(blank, /Send the first message to start this conversation\./)

  const queued = renderToStaticMarkup(
    createElement(ConversationThread, {
      compact: true,
      groups: [],
      actions,
      empty,
      optimisticMessages: [{ id: 'o1', text: 'First message', baseline: 0 }],
      optimisticActions: { onRetry: () => undefined, onDelete: () => undefined },
    }),
  )
  assert.doesNotMatch(queued, /Send the first message to start this conversation\./)
  assert.match(queued, /First message/)
})

test('agent messages render persisted CTA actions', () => {
  const item: ConversationItem = {
    id: 'm1',
    type: 'agentMessage',
    text: 'Which AI provider should this project use?',
    ctas: [
      {
        id: 'openai',
        label: 'OpenAI',
        description: 'Sign in with Codex',
        action: 'setup-provider:openai',
        tone: 'primary',
      },
      {
        id: 'deepseek',
        label: 'DeepSeek',
        description: 'Use an API key',
        action: 'setup-provider:deepseek',
      },
    ],
  }
  const markup = renderToStaticMarkup(
    createElement(ConversationMessage, {
      item,
      featureId: '',
      agentId: null,
      compact: true,
      onCta: () => undefined,
    }),
  )
  assert.match(markup, /OpenAI/)
  assert.match(markup, /Sign in with Codex/)
  assert.match(markup, /DeepSeek/)
  assert.match(markup, /Use an API key/)
  assert.doesNotMatch(markup, /disabled=""/)
  const withoutHandler = renderToStaticMarkup(
    createElement(ConversationMessage, {
      item,
      featureId: '',
      agentId: null,
      compact: true,
    }),
  )
  assert.match(withoutHandler, /disabled=""/)
})

test('the agent plan is pinned once at the end, with its active step in the working line', () => {
  const items: ConversationItem[] = [
    { id: 'u1', type: 'userMessage', text: 'Remove 3D previews' },
    { id: 'a1', type: 'commandExecution', command: 'rg three' },
    {
      id: 'plan',
      type: 'agentPlan',
      plan: [
        { text: 'Remove packages', status: 'completed' },
        {
          text: 'Clean up editor',
          status: 'in_progress',
          activeText: 'Cleaning up editor',
        },
        { text: 'Run tests', status: 'pending' },
      ],
    },
    { id: 'a2', type: 'commandExecution', command: 'rm -r three' },
  ]
  const groups = groupConversationItems(items)
  assert.equal(groups.length, 2)
  assert.equal('activity' in groups[1] && groups[1].activity.length, 2)
  const { plan } = agentPlanFromItems({ items })
  assert.equal(plan?.activeText, 'Cleaning up editor')
  const html = renderToStaticMarkup(
    createElement(ConversationThread, {
      compact: true,
      groups,
      actions,
      plan,
      working: { active: true, progress: 'narration' },
    }),
  )
  assert.match(html, /1\/3 done/)
  assert.match(html, /Clean up editor/)
  assert.match(html, /Cleaning up editor/)
  assert.doesNotMatch(html, /narration/)
  assert.ok(html.indexOf('1/3 done') < html.indexOf('role="status"'))
})
