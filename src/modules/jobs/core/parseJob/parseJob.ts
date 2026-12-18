import {
  JOB_HABIT_MAX_BYTES,
  jobFrontMatterSchema,
  type Job,
  type JobExample,
  type JobSetupItem,
} from '../../../../schemas/job.schema'

/** Thrown for a `JOB.md` that cannot be read; the list shows the message. */
export class JobFormatError extends Error {}

const frontMatterPattern = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/

/**
 * Flat `key: value` lines. Not YAML: a description may hold ": " and a colour
 * may start with "#" without quotes. Matching quotes around a value are
 * dropped.
 */
function parseFrontMatter(props: { text: string }): { fields: Record<string, string> } {
  const fields: Record<string, string> = {}
  props.text.split(/\r?\n/).forEach((line, index) => {
    if (!line.trim() || line.trimStart().startsWith('#')) return
    const match = /^([A-Za-z][\w-]*):\s*(.*?)\s*$/.exec(line)
    if (!match)
      throw new JobFormatError(
        `Front matter line ${index + 1}: write it as "key: value" on one line.`,
      )
    const quoted = /^(["'])(.*)\1$/.exec(match[2])
    fields[match[1]] = quoted ? quoted[2] : match[2]
  })
  return { fields }
}

/** The `## Heading` sections of a Markdown body, keyed by lowercase heading. */
function splitSections(props: { body: string }): { sections: Map<string, string> } {
  const sections = new Map<string, string>()
  let heading: string | null = null
  let lines: string[] = []
  const flush = () => {
    if (heading !== null) sections.set(heading, lines.join('\n').trim())
  }
  props.body.split(/\r?\n/).forEach((line) => {
    const match = /^##\s+(.+?)\s*$/.exec(line)
    if (match) {
      flush()
      heading = match[1].toLowerCase()
      lines = []
      return
    }
    lines.push(line)
  })
  flush()
  return { sections }
}

/** "- Label: text" bullets of "What it sets up". */
function parseAdds(props: { text: string | undefined }): { adds: JobSetupItem[] } {
  if (!props.text) return { adds: [] }
  const adds = props.text.split(/\r?\n/).flatMap((line) => {
    const match = /^\s*[-*]\s+([^:]+):\s*(.+)$/.exec(line)
    return match ? [{ label: match[1].trim(), text: match[2].trim() }] : []
  })
  return { adds }
}

/** One example run: `Title:` and `You:` at the top, `Card:` and `Options:` at the end. */
function parseExample(props: { text: string }): { example: JobExample } {
  const lines = props.text.split(/\r?\n/)
  let title: string | undefined
  let you: string | undefined
  let card: string | undefined
  let options: string[] = []
  const take = (prefix: string, line: string | undefined) =>
    line?.startsWith(prefix) ? line.slice(prefix.length).trim() : undefined
  while (lines.length && !lines[0].trim()) lines.shift()
  const firstTitle = take('Title:', lines[0])
  if (firstTitle !== undefined) {
    title = firstTitle
    lines.shift()
  }
  while (lines.length && !lines[0].trim()) lines.shift()
  const firstYou = take('You:', lines[0])
  if (firstYou !== undefined) {
    you = firstYou
    lines.shift()
  }
  while (lines.length && !lines.at(-1)?.trim()) lines.pop()
  const lastOptions = take('Options:', lines.at(-1))
  if (lastOptions !== undefined) {
    options = lastOptions
      .split('|')
      .map((option) => option.trim())
      .filter(Boolean)
    lines.pop()
  }
  while (lines.length && !lines.at(-1)?.trim()) lines.pop()
  const lastCard = take('Card:', lines.at(-1))
  if (lastCard !== undefined) {
    card = lastCard
    lines.pop()
  }
  return {
    example: {
      ...(title ? { title } : {}),
      ...(you ? { you } : {}),
      body: lines.join('\n').trim(),
      ...(card ? { card } : {}),
      options,
    },
  }
}

/**
 * Parses a `JOB.md`: front matter for its card, then the fixed sections
 * (About, What it sets up, Example…, Setting it up, Each run, Habit). Nothing
 * in the file is executed.
 */
export function parseJob(props: {
  id: string
  markdown: string
  source: Job['source']
  file?: string
}): { job: Job } {
  const match = frontMatterPattern.exec(props.markdown)
  if (!match) throw new JobFormatError('JOB.md needs front matter between --- lines.')
  const { fields } = parseFrontMatter({ text: match[1] })
  const front = jobFrontMatterSchema.safeParse(fields)
  if (!front.success) {
    const issue = front.error.issues[0]
    throw new JobFormatError(
      `Front matter ${issue?.path.join('.') || 'field'}: ${issue?.message ?? 'is invalid'}.`,
    )
  }
  const { sections } = splitSections({ body: match[2] })
  const habit = sections.get('habit') || undefined
  if (habit && Buffer.byteLength(habit) > JOB_HABIT_MAX_BYTES)
    throw new JobFormatError(
      `The Habit section is ${Buffer.byteLength(habit)} bytes; keep it under ${JOB_HABIT_MAX_BYTES}.`,
    )
  const setup = sections.get('setting it up') || undefined
  const eachRun = sections.get('each run') || undefined
  if (!habit && !setup)
    throw new JobFormatError('A job needs a "Setting it up" section, a "Habit", or both.')
  const examples = [...sections]
    .filter(([heading]) => /^example(\s+\d+)?$/.test(heading))
    .map(([, text]) => parseExample({ text }).example)
  return {
    job: {
      ...front.data,
      id: props.id,
      source: props.source,
      ...(props.file ? { file: props.file } : {}),
      ...(sections.get('about') ? { about: sections.get('about') } : {}),
      adds: parseAdds({ text: sections.get('what it sets up') }).adds,
      examples,
      ...(setup ? { setup } : {}),
      ...(eachRun ? { eachRun } : {}),
      ...(habit ? { habit } : {}),
      markdown: props.markdown,
    },
  }
}

/** A habit-only job switches on without a setup conversation. */
export function isHabitOnlyJob(props: { job: Job }): boolean {
  return Boolean(props.job.habit) && !props.job.setup && !props.job.eachRun
}
