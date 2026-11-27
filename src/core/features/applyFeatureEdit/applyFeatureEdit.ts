import { readdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import * as ts from 'typescript'

import { AgentCenterError, ERROR_CODES } from '../../errors/AgentCenterError'
import { formatSourceForPath } from '../../formatting/formatProjectSource'

export type FeatureArrayProperty = 'openQuestions' | 'decisions'

type ArrayLocation = {
  path: string
  source: string
  start: number
  end: number
  indentation: string
}

const MAX_FILES = 60

async function listSourceFiles(directory: string, depth = 0): Promise<string[]> {
  if (depth > 3) return []
  const entries = await readdir(directory, { withFileTypes: true }).catch(() => [])
  const files: string[] = []
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue
    const path = join(directory, entry.name)
    if (entry.isDirectory()) {
      files.push(...(await listSourceFiles(path, depth + 1)))
      if (files.length >= MAX_FILES) return files.slice(0, MAX_FILES)
    } else if (entry.isFile() && entry.name.endsWith('.ts')) {
      files.push(path)
      if (files.length >= MAX_FILES) return files.slice(0, MAX_FILES)
    }
  }
  return files
}

function findArray(props: {
  path: string
  source: string
  property: FeatureArrayProperty
}): ArrayLocation | null {
  const sourceFile = ts.createSourceFile(
    props.path,
    props.source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  )
  let found: { start: number; end: number } | null = null

  const matchesArray = (node: ts.Node): node is ts.ArrayLiteralExpression =>
    ts.isArrayLiteralExpression(node)

  const visit = (node: ts.Node): void => {
    if (found) return
    if (ts.isPropertyAssignment(node) && matchesArray(node.initializer)) {
      const propertyName =
        ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)
          ? node.name.text
          : undefined
      if (propertyName === props.property) {
        found = {
          start: node.initializer.getStart(sourceFile),
          end: node.initializer.getEnd(),
        }
        return
      }
    }
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === props.property &&
      node.initializer &&
      matchesArray(node.initializer)
    ) {
      found = {
        start: node.initializer.getStart(sourceFile),
        end: node.initializer.getEnd(),
      }
      return
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  if (!found) return null

  const location = found as { start: number; end: number }
  const lineStart = props.source.lastIndexOf('\n', location.start) + 1
  const indentation =
    props.source.slice(lineStart, location.start).match(/^\s*/)?.[0] ?? ''
  return {
    path: props.path,
    source: props.source,
    start: location.start,
    end: location.end,
    indentation,
  }
}

function serializeArray(props: { value: unknown; indentation: string }): string {
  return JSON.stringify(props.value, null, 2)
    .split('\n')
    .map((line, index) => (index === 0 ? line : `${props.indentation}${line}`))
    .join('\n')
}

/**
 * Rewrites one authored array in a feature definition, whether the feature keeps
 * its definition inline (`feature.ts`) or split into modules (`discovery.ts`,
 * `decisions/decisions.ts`). The caller owns validation and rollback; this
 * function only performs the atomic source edit.
 */
export async function applyFeatureEdit(props: {
  featureDirectory: string
  property: FeatureArrayProperty
  value: unknown
}): Promise<{ path: string; previousSource: string; nextSource: string }> {
  const files = await listSourceFiles(props.featureDirectory)
  let location: ArrayLocation | null = null
  for (const path of files) {
    const source = await readFile(path, 'utf8')
    const candidate = findArray({ path, source, property: props.property })
    if (candidate) {
      location = candidate
      break
    }
  }
  if (!location) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: `This feature does not declare an editable ${props.property} array in its definition files.`,
      details: { featureDirectory: props.featureDirectory, property: props.property },
    })
  }

  const serialized = serializeArray({
    value: props.value,
    indentation: location.indentation,
  })
  const nextSource = await formatSourceForPath({
    path: location.path,
    text: `${location.source.slice(0, location.start)}${serialized}${location.source.slice(location.end)}`,
  })
  const temporary = `${location.path}.${process.pid}.tmp`
  await writeFile(temporary, nextSource, 'utf8')
  await rename(temporary, location.path)
  return { path: location.path, previousSource: location.source, nextSource }
}

export async function restoreFeatureSource(props: {
  path: string
  source: string
}): Promise<void> {
  const temporary = `${props.path}.${process.pid}.restore.tmp`
  await writeFile(temporary, props.source, 'utf8')
  await rename(temporary, props.path)
}
