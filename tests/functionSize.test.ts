import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { measureFunctions } from './architecture/measureFunctions'

/** Lines of code a function may have. Split longer ones into hooks, helpers or components. */
const MAX_FUNCTION_LINES = 150
const ALLOWANCE_FILE = 'tests/architecture/oversizedFunctions.json'

/**
 * Functions that were already longer than the limit when it was introduced.
 * An entry may only shrink: never add one or raise its number. Split the
 * function instead, and delete its entry once it fits.
 */
const allowance = JSON.parse(readFileSync(ALLOWANCE_FILE, 'utf8')) as Record<
  string,
  number
>

const sourceFiles = (): string[] =>
  execFileSync(
    'git',
    ['ls-files', '--cached', '--others', '--exclude-standard', 'src', 'desktop'],
    { encoding: 'utf8' },
  )
    .split('\n')
    .filter((file) => /\.(ts|tsx|mts|cts)$/.test(file) && !file.endsWith('.d.ts'))
    .filter((file) => existsSync(file))

test(`functions stay within ${MAX_FUNCTION_LINES} lines of code, and oversized ones only shrink`, () => {
  const sizes = new Map(
    sourceFiles().flatMap((file) =>
      measureFunctions({ file, text: readFileSync(file, 'utf8') }).map(
        (measured) => [measured.key, measured.lines] as const,
      ),
    ),
  )
  const problems: string[] = []
  sizes.forEach((lines, key) => {
    const limit = allowance[key] ?? MAX_FUNCTION_LINES
    if (lines > limit)
      problems.push(
        allowance[key]
          ? `${key} grew to ${lines} lines (allowance ${limit}). Split it instead.`
          : `${key} has ${lines} lines of code (limit ${MAX_FUNCTION_LINES}). Split it into hooks, helpers or components.`,
      )
  })
  Object.entries(allowance).forEach(([key, limit]) => {
    const lines = sizes.get(key)
    if (lines === undefined || lines <= MAX_FUNCTION_LINES)
      problems.push(
        `${key} no longer needs an allowance: remove it from ${ALLOWANCE_FILE}.`,
      )
    else if (lines < limit)
      problems.push(`${key} shrank to ${lines} lines: lower its allowance from ${limit}.`)
  })
  assert.deepEqual(problems, [])
})

test('the function measure counts code, not blank or comment lines', () => {
  const text = [
    'export function short() {',
    '  // a comment',
    '',
    '  /* a block',
    '     comment */',
    '  return 1',
    '}',
    'const routes = { handle: () => {',
    '  return 2',
    '} }',
  ].join('\n')
  assert.deepEqual(measureFunctions({ file: 'example.ts', text }), [
    { key: 'example.ts::short', lines: 3 },
    { key: 'example.ts::routes.handle', lines: 3 },
  ])
})
