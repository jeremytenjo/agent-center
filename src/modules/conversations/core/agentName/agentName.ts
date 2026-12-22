/** Turns a goal into a short, human-readable agent name. */
export function agentNameFromGoal(goal: string): string {
  const clean = goal
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#>*_`]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!clean) return ''
  const firstSentence = clean.split(/(?<=[.!?])\s/)[0] ?? clean
  const words = firstSentence.split(' ').slice(0, 8)
  let name = words
    .join(' ')
    .replace(/[.,;:!?]+$/g, '')
    .trim()
  if (name.length > 60) name = `${name.slice(0, 57).trimEnd()}…`
  return name ? `${name.charAt(0).toUpperCase()}${name.slice(1)}` : ''
}

/** Derives an agent name from the first user message, ignoring conversational lead-ins. */
export function agentNameFromMessage(message: string): string {
  const cleaned = message
    .replace(
      /^(?:hey|hi|hello|please|can you|could you|would you|i want to|i need to|let's|help me)[\s,]+/i,
      '',
    )
    .trim()
  return agentNameFromGoal(cleaned)
}
