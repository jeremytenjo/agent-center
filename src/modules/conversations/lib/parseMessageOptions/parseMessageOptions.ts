export type ParsedMessageOption = {
  id: string
  marker: string
  label: string
  description?: string
  recommended: boolean
  rawText: string
}

export type ParsedMessageOptions = {
  /** Markdown before the question/options block, rendered normally above the card. */
  introMarkdown: string
  /** The question or prompt shown as the card's heading. */
  prompt: string
  /** Optional context sentence(s) from the prompt paragraph, shown above the options. */
  subtitle?: string
  options: ParsedMessageOption[]
  /** Any short trailing note after the options list. */
  outroMarkdown: string
}

const RECOMMENDED_PREFIX =
  /^\s*(?:\(\s*recommended\s*\)|\[\s*recommended\s*\]|recommended\s*[:\-–—])\s*/i
const RECOMMENDED_SUFFIX =
  /\s*(?:\(\s*recommended\s*\)|\[\s*recommended\s*\]|[—–-]\s*recommended)\s*$/i

/** Strips a "(Recommended)" marker from an option label and reports whether it was present. */
export function parseRecommendedOption(props: { text: string }): {
  label: string
  recommended: boolean
} {
  const trimmed = props.text.trim()
  if (RECOMMENDED_PREFIX.test(trimmed)) {
    return {
      label: trimmed.replace(RECOMMENDED_PREFIX, '').trim(),
      recommended: true,
    }
  }
  if (RECOMMENDED_SUFFIX.test(trimmed)) {
    return {
      label: trimmed.replace(RECOMMENDED_SUFFIX, '').trim(),
      recommended: true,
    }
  }
  return { label: trimmed, recommended: false }
}

type RawOptionMatch = {
  lineIndex: number
  endLineIndex: number
  marker: string
  explicitBracket: boolean
  body: string
}

const BRACKET_OPTION_RE = /^(?:[-*+]\s+)?\[(\d+|[A-Za-z])\]\s+(.+)$/
const NUMBERED_OPTION_RE = /^(?:[-*+]\s+)?(?:\*\*)?(\d+|[A-Za-z])[.)](?:\*\*)?\s+(.+)$/
const CONTINUATION_RE =
  /^(?:\s{2,}|\t)(?!\s*(?:[-*+]\s+)?(?:\[|\d+[.)]|[A-Za-z][.)]))(.+)$/

const QUESTION_CUE_RE =
  /(?:\?|\b(?:choose|select|pick|prefer|which\s+(?:one|option|approach|path|way|direction|style|format|version)|how\s+(?:would\s+you|do\s+you|should\s+we)|what\s+(?:would\s+you|do\s+you|should\s+we)|reply\s+with|let\s+me\s+know\s+(?:which|what|how))\b)/i

function isCodeFence(line: string): boolean {
  return /^\s*(?:```|~~~)/.test(line)
}

function matchOptionStart(line: string): {
  marker: string
  explicitBracket: boolean
  body: string
} | null {
  const bracket = BRACKET_OPTION_RE.exec(line.trim())
  if (bracket) {
    return { marker: bracket[1], explicitBracket: true, body: bracket[2].trim() }
  }
  const numbered = NUMBERED_OPTION_RE.exec(line.trim())
  if (numbered) {
    return { marker: numbered[1], explicitBracket: false, body: numbered[2].trim() }
  }
  return null
}

function isSequentialMarkers(markers: string[]): boolean {
  if (markers.length < 2) return false
  const allNumeric = markers.every((m) => /^\d+$/.test(m))
  if (allNumeric) {
    const nums = markers.map((m) => Number(m))
    return nums[0] === 1 && nums.every((n, i) => n === i + 1)
  }
  const allAlpha = markers.every((m) => /^[A-Za-z]$/.test(m))
  if (allAlpha) {
    const codes = markers.map((m) => m.toUpperCase().charCodeAt(0))
    return codes[0] === 65 && codes.every((c, i) => c === 65 + i)
  }
  return false
}

function splitLabelAndDescription(text: string): {
  label: string
  description?: string
} {
  // Bold lead-in: **Keep existing simulation** — description (or : / -)
  const boldLead = /^\*\*(.+?)\*\*\s*(?:[—–:-]\s*|\s+)(.+)$/.exec(text)
  if (boldLead) {
    const label = boldLead[1].trim()
    const description = boldLead[2].trim()
    if (label && description) return { label, description }
  }
  // Plain bold wrapper with no trailing description
  const onlyBold = /^\*\*(.+?)\*\*$/.exec(text)
  if (onlyBold) return { label: onlyBold[1].trim() }

  // Em-dash / en-dash / colon separator when the prefix looks like a short title
  const dashSplit = /^([^—–]{3,72}?)\s+[—–]\s+(.+)$/.exec(text)
  if (dashSplit) {
    return { label: dashSplit[1].trim(), description: dashSplit[2].trim() }
  }
  const colonSplit = /^([^:]{3,64}?):\s+(.{16,})$/.exec(text)
  if (colonSplit && !/^https?$/i.test(colonSplit[1].trim())) {
    return { label: colonSplit[1].trim(), description: colonSplit[2].trim() }
  }
  return { label: text }
}

function splitPromptParagraph(paragraph: string): {
  prompt: string
  subtitle?: string
} {
  const cleaned = paragraph.replace(/\s+/g, ' ').trim()
  if (!cleaned) return { prompt: 'Choose an option' }
  // If a paragraph has context sentences followed by a question sentence,
  // elevate the question to the heading and keep the context as the subtitle.
  const sentences = cleaned.split(/(?<=[.!])\s+(?=[A-Z])/)
  if (sentences.length >= 2) {
    const last = sentences[sentences.length - 1]
    if (last.endsWith('?') || QUESTION_CUE_RE.test(last)) {
      return {
        prompt: last,
        subtitle: sentences.slice(0, -1).join(' '),
      }
    }
  }
  return { prompt: cleaned }
}

function collectOptionBlocks(lines: string[]): RawOptionMatch[][] {
  const blocks: RawOptionMatch[][] = []
  let inCode = false
  let current: RawOptionMatch[] = []

  lines.forEach((line, index) => {
    if (isCodeFence(line)) {
      inCode = !inCode
      if (current.length > 0) {
        blocks.push(current)
        current = []
      }
      return
    }
    if (inCode) return

    const trimmed = line.trim()
    if (!trimmed) return

    const start = matchOptionStart(line)
    if (start) {
      current.push({
        lineIndex: index,
        endLineIndex: index,
        marker: start.marker,
        explicitBracket: start.explicitBracket,
        body: start.body,
      })
      return
    }

    const lastOption = current[current.length - 1]
    const continuation = CONTINUATION_RE.exec(line)
    if (lastOption && continuation && index === lastOption.endLineIndex + 1) {
      lastOption.body = `${lastOption.body} ${continuation[1].trim()}`
      lastOption.endLineIndex = index
      return
    }

    if (current.length > 0) {
      blocks.push(current)
      current = []
    }
  })

  if (current.length > 0) blocks.push(current)
  return blocks
}

/**
 * Extracts an interactive checklist of options from an agent's markdown message
 * when the message ends with a clear set of numbered or lettered choices.
 */
export function parseMessageOptions(props: { text: string }): {
  options: ParsedMessageOptions | null
} {
  const text = props.text.trim()
  if (!text) return { options: null }

  const lines = text.split('\n')
  const blocks = collectOptionBlocks(lines)
  const block = blocks[blocks.length - 1]
  if (!block || block.length < 2 || block.length > 10) return { options: null }

  const markers = block.map((item) => item.marker)
  if (!isSequentialMarkers(markers)) return { options: null }

  const firstLine = block[0].lineIndex
  const lastLine = block[block.length - 1].endLineIndex
  const trailingLines = lines.slice(lastLine + 1).filter((line) => line.trim().length > 0)
  // Only convert an option list near the end of the message (at most 2 short trailing lines).
  if (trailingLines.length > 2) return { options: null }
  const trailingText = trailingLines.join('\n').trim()
  if (trailingText.length > 240) return { options: null }

  const beforeText = lines.slice(0, firstLine).join('\n').trim()
  const beforeParagraphs = beforeText ? beforeText.split(/\n{2,}/) : []
  const leadParagraph = beforeParagraphs[beforeParagraphs.length - 1]?.trim() ?? ''

  const hasExplicitBrackets = block.every((item) => item.explicitBracket)
  const hasQuestionContext =
    QUESTION_CUE_RE.test(leadParagraph) || QUESTION_CUE_RE.test(trailingText)
  if (!hasExplicitBrackets && !hasQuestionContext) return { options: null }

  const useLeadAsPrompt =
    leadParagraph.length > 0 &&
    leadParagraph.length <= 360 &&
    !leadParagraph.startsWith('#') &&
    !leadParagraph.startsWith('```')

  const introMarkdown = useLeadAsPrompt
    ? beforeParagraphs.slice(0, -1).join('\n\n').trim()
    : beforeText

  const promptSource = useLeadAsPrompt
    ? leadParagraph
    : trailingText || 'Choose an option'
  const { prompt, subtitle } = splitPromptParagraph(promptSource)
  const outroMarkdown = useLeadAsPrompt ? trailingText : ''

  const parsedOptions: ParsedMessageOption[] = block.map((entry) => {
    const { label: withoutRecommended, recommended } = parseRecommendedOption({
      text: entry.body,
    })
    const { label, description } = splitLabelAndDescription(withoutRecommended)
    return {
      id: `${entry.marker}:${label}`,
      marker: entry.marker,
      label,
      ...(description ? { description } : {}),
      recommended,
      rawText: withoutRecommended,
    }
  })

  return {
    options: {
      introMarkdown,
      prompt,
      ...(subtitle ? { subtitle } : {}),
      options: parsedOptions,
      outroMarkdown,
    },
  }
}

/** Formats the user's checked options and optional custom note into a clear chat reply. */
export function formatOptionSelectionReply(props: {
  selected: ParsedMessageOption[]
  customText?: string
}): { text: string } {
  const custom = props.customText?.trim() ?? ''
  const selected = props.selected
  if (selected.length === 0 && !custom) return { text: '' }

  if (selected.length === 1 && !custom) {
    const only = selected[0]
    return { text: `[${only.marker}] ${only.rawText}` }
  }

  const lines = selected.map((option) => `- [${option.marker}] ${option.rawText}`)
  if (custom) {
    if (lines.length === 0) return { text: custom }
    lines.push(`- Other: ${custom}`)
  }
  return { text: lines.join('\n') }
}
