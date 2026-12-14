import { existsSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'

import {
  detectProjectFormatter,
  resolveFormatterExecutable,
  type ProjectFormatterChoice,
} from './detectProjectFormatter'
import { run } from './runProcess'

const supported =
  /\.(?:[cm]?[jt]sx?|jsonc?|json5|css|scss|less|html?|md|mdx|ya?ml|toml|graphql|vue|svelte|astro)$/i
const biomeSupported = /\.(?:[cm]?[jt]sx?|jsonc?|css|graphql|gql)$/i

function supportsFormatter(props: {
  formatter: ProjectFormatterChoice
  path: string
}): boolean {
  return props.formatter.name === 'biome'
    ? biomeSupported.test(props.path)
    : supported.test(props.path)
}

function formatterArguments(props: {
  formatter: ProjectFormatterChoice
  path: string
}): string[] {
  const config = props.formatter.configPath
  if (props.formatter.name === 'biome')
    return [
      'format',
      '--stdin-file-path',
      props.path,
      ...(config ? ['--config-path', config] : []),
    ]
  return ['--stdin-filepath', props.path, ...(config ? ['--config', config] : [])]
}

export type FormatProjectSourceResult =
  | { formatted: true; text: string; formatter: ProjectFormatterChoice['name'] }
  | {
      formatted: false
      text: string
      reason: 'no-formatter' | 'unsupported-file' | 'not-installed' | 'failed'
      message?: string
    }

/**
 * Formats text the way the project's own formatter setup would (`oxfmt`,
 * Prettier, or Biome, with its config and ignore files), before Agent Center
 * writes it into the project. A project without a formatter setup is left
 * as-is. `path` is project-relative and only selects the parser, config, and
 * ignore rules; nothing is read from or written to it here.
 */
export async function formatProjectSource(props: {
  root: string
  path: string
  text: string
}): Promise<FormatProjectSourceResult> {
  const { formatter } = detectProjectFormatter({ root: props.root })
  if (formatter.source === 'fallback')
    return { formatted: false, text: props.text, reason: 'no-formatter' }
  if (!supportsFormatter({ formatter, path: props.path }))
    return { formatted: false, text: props.text, reason: 'unsupported-file' }
  const executable = resolveFormatterExecutable({
    root: props.root,
    name: formatter.name,
  })
  if (!executable)
    return {
      formatted: false,
      text: props.text,
      reason: 'not-installed',
      message: `Formatting is configured with ${formatter.name}, but its CLI is not installed in this project.`,
    }
  const args = formatterArguments({ formatter, path: props.path })
  const result = await run({
    command: executable.kind === 'node' ? process.execPath : executable.executable,
    args: executable.kind === 'node' ? [executable.executable, ...args] : args,
    cwd: props.root,
    input: props.text,
  }).catch((error: unknown) => ({
    stdout: '',
    stderr: error instanceof Error ? error.message : String(error),
    code: 1,
  }))
  if (result.code !== 0 || (!result.stdout && props.text.length))
    return {
      formatted: false,
      text: props.text,
      reason: 'failed',
      message: `Formatting failed: ${result.stderr.trim() || `${formatter.name} could not format this file.`}`,
    }
  let text = result.stdout
  if (props.text.includes('\r\n')) text = text.replace(/\r?\n/g, '\r\n')
  return { formatted: true, text, formatter: formatter.name }
}

/** Formats with the project's formatter when it can; otherwise returns the text unchanged. */
export async function formatProjectSourceOrKeep(props: {
  root: string
  path: string
  text: string
}): Promise<string> {
  return (await formatProjectSource(props)).text
}

/** The nearest ancestor with a `.git` entry (a repository or worktree root). */
export function findProjectRootFor(path: string): string | null {
  let directory = resolve(path)
  for (;;) {
    if (existsSync(join(directory, '.git'))) return directory
    const parent = dirname(directory)
    if (parent === directory) return null
    directory = parent
  }
}

/**
 * Formats a file Agent Center is about to write, given its absolute path.
 * Finds the owning project from the path; outside a project the text is kept.
 */
export async function formatSourceForPath(props: {
  path: string
  text: string
  root?: string
}): Promise<string> {
  const root = props.root ?? findProjectRootFor(dirname(props.path))
  if (!root) return props.text
  const path = relative(root, props.path)
  if (!path || path.startsWith('..') || isAbsolute(path)) return props.text
  return formatProjectSourceOrKeep({ root, path, text: props.text })
}
