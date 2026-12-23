import { redactActivityText } from '../../../../../../core/activity/conversationContext/conversationContext'

export const placeholderTitle =
  /^(?:untitled(?: conversation)?|new conversation|project setup(?: \(previous\))?|continue|go on|go|ok(?:ay)?|yes|no|thanks?(?: you)?|hi|hello)[.!?]*$/i

export const cosmeticChange =
  /\b(?:colou?rs?|font(?:[- ]?(?:sizes?|weights?|family|families))?s?|padding|margins?|spacing|gaps?|borders?|radius|rounded|shadows?|opacity|icons?|logos?|align(?:ed|ment)?|cent(?:er|re)(?:ed)?|bold|italic|underlined?|css|style|styles|styling|sizes?|sizing|width|height|bigger|smaller|larger|wider|narrower|taller|shorter|pixels?|\d+px|typos?|spelling|wording|labels?|tooltips?|placeholders?|whitespace|indent(?:ation)?|lint(?:ing)?|prettier|formatting|version bump|bump)\b/i

export const substantiveChange =
  /\b(?:implement\w*|build\w*|architecture|refactor\w*|migrat\w*|performance|latency|throughput|benchmark\w*|cach(?:e|ing)|security|auth\w*|crash\w*|deadlock\w*|race condition|leak\w*|regression\w*|database|schema|sync\w*|pipeline\w*|algorithm\w*|redesign\w*|workflow\w*|integrat\w*|api|endpoint\w*|feature\w*|support for|from scratch)\b/i

export const meaningful = new Set([
  'decision',
  'discovery',
  'experiment',
  'solution',
  'implementation-outcome',
  'lesson',
  'milestone',
])

export const conversationWindowDays = 30

export const conversationSources: Record<string, string> = {
  'standalone-conversation': 'Agent Center chat',
  'feature-state': 'Feature agent chat',
  'external:claude-code': 'Claude Code session',
  'external:codex': 'Codex session',
  'external:deepseek-harness': 'DeepSeek session',
  'external:antigravity': 'Antigravity session',
}

/**
 * True when a conversation title describes an obvious small change, such as
 * a colour, font size, spacing or copy tweak, that is not worth a story.
 */
export function isSmallChangeTitle(props: { title: string }): boolean {
  const title = props.title.trim()
  if (placeholderTitle.test(title)) return true
  if (title.split(/\s+/).filter(Boolean).length < 3) return true
  return cosmeticChange.test(title) && !substantiveChange.test(title)
}

/** The first line of a user message that reads like a request, or undefined. */
export function titleFromMessage(props: { text: string }): string | undefined {
  const text = props.text
    .replace(/<([a-z][\w-]*)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .trim()
  if (!text || /^(?:caveat:|\[request interrupted|\/[a-z])/i.test(text)) return undefined
  return text.split('\n').find((line) => line.trim())
}

export function shortTitle(props: { text: string }): string {
  const text = redactActivityText({ text: props.text }).text.replace(/\s+/g, ' ').trim()
  if (!text) return 'Development activity'
  if (text.length <= 120) return text[0]!.toUpperCase() + text.slice(1)
  const cut = text.slice(0, 119)
  const word = cut.lastIndexOf(' ')
  const short = (word > 60 ? cut.slice(0, word) : cut).replace(/[\s,;:.-]+$/, '')
  return short[0]!.toUpperCase() + short.slice(1) + '…'
}

export type ConversationOutcome =
  | 'opportunity'
  | 'small-change'
  | 'stale'
  | 'no-reply'
  | 'untitled'
