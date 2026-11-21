import { execFile } from 'node:child_process'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

export type ComposerFile = { path: string }
export type ComposerSkill = { name: string; description: string }

export async function listComposerFiles(props: {
  root: string
  query?: string
}): Promise<ComposerFile[]> {
  let stdout = ''
  try {
    const result = await execFileAsync(
      'git',
      ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
      { cwd: props.root, maxBuffer: 16 * 1024 * 1024 },
    )
    stdout = result.stdout
  } catch {
    return []
  }
  const needle = props.query?.trim().toLowerCase() ?? ''
  const files = stdout
    .split('\0')
    .filter(Boolean)
    .map((path) => path.replace(/\\/g, '/'))
  const matches = needle
    ? files.filter((path) => path.toLowerCase().includes(needle))
    : files
  return matches
    .map((path) => {
      const lower = path.toLowerCase()
      const base = lower.slice(lower.lastIndexOf('/') + 1)
      const score = lower.startsWith(needle)
        ? 0
        : base.startsWith(needle)
          ? 1
          : lower.includes(needle)
            ? 2
            : 3
      return { path, score }
    })
    .sort(
      (left, right) => left.score - right.score || left.path.localeCompare(right.path),
    )
    .slice(0, 50)
    .map(({ path }) => ({ path }))
}

const frontmatterValue = (content: string, key: string): string => {
  const match = new RegExp(`^${key}:\\s*(.+)$`, 'im').exec(content)
  return match?.[1]?.trim().replace(/^["']|["']$/g, '') ?? ''
}

export async function listComposerSkills(props: {
  root: string
}): Promise<ComposerSkill[]> {
  const root = join(props.root, '.agents', 'skills')
  let entries: string[]
  try {
    entries = await readdir(root)
  } catch {
    return []
  }
  const skills: ComposerSkill[] = []
  for (const entry of entries) {
    try {
      const content = await readFile(join(root, entry, 'SKILL.md'), 'utf8')
      const name = frontmatterValue(content, 'name') || entry
      const description =
        frontmatterValue(content, 'description') ||
        content
          .split('\n')
          .find((line) => line.trim().startsWith('# '))
          ?.replace(/^#\s+/, '') ||
        ''
      skills.push({ name, description: description.slice(0, 240) })
    } catch {
      /* Not a skill directory. */
    }
  }
  return skills.sort((left, right) => left.name.localeCompare(right.name))
}
