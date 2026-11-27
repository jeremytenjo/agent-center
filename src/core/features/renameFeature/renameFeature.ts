import { readFile, rename, writeFile } from 'node:fs/promises'

import * as ts from 'typescript'

import { AgentCenterError, ERROR_CODES } from '../../errors/AgentCenterError'
import {
  changedPlanSections,
  computePlanSections,
} from '../../version/computePlanSections/computePlanSections'
import { loadFeatureBundle } from '../loadFeatureBundle/loadFeatureBundle'
import { formatSourceForPath } from '../../formatting/formatProjectSource'

function titleLiteralRange(props: { path: string; source: string }): {
  start: number
  end: number
} {
  const sourceFile = ts.createSourceFile(
    props.path,
    props.source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  )
  let range: { start: number; end: number } | undefined
  const visit = (node: ts.Node): void => {
    if (range) return
    if (ts.isPropertyAssignment(node) && ts.isStringLiteral(node.initializer)) {
      const name =
        ts.isIdentifier(node.name) || ts.isStringLiteral(node.name) ? node.name.text : ''
      if (name === 'title') {
        range = {
          start: node.initializer.getStart(sourceFile),
          end: node.initializer.getEnd(),
        }
        return
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  if (!range) {
    throw new AgentCenterError({
      code: ERROR_CODES.unsupportedDefinition,
      message:
        'The feature title is not a string literal in its definition, so it cannot be renamed automatically.',
      details: { path: props.path },
    })
  }
  return range
}

/**
 * Renames a feature by rewriting its authored `title`. The plan version changes,
 * so any approval recorded against the old title becomes stale. The source is
 * restored when the edited definition no longer loads or validates.
 */
export async function renameFeature(props: {
  root: string
  featureId: string
  title: string
}): Promise<{
  featureId: string
  title: string
  planVersion: string
  changedSections: string[]
  path: string
}> {
  const title = props.title.replace(/\s+/g, ' ').trim()
  if (!title) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'A feature title is required.',
    })
  }
  if (title.length > 160) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'Keep the feature title under 160 characters.',
    })
  }

  const before = await loadFeatureBundle({ root: props.root, featureId: props.featureId })
  if (before.feature.title === title) {
    return {
      featureId: before.feature.id,
      title,
      planVersion: before.planVersion,
      changedSections: [],
      path: before.entryFile,
    }
  }

  const path = before.entryFile
  const source = await readFile(path, 'utf8')
  const range = titleLiteralRange({ path, source })
  const nextSource = await formatSourceForPath({
    path,
    text: `${source.slice(0, range.start)}${JSON.stringify(title)}${source.slice(range.end)}`,
  })
  const temporary = `${path}.${process.pid}.tmp`
  await writeFile(temporary, nextSource, 'utf8')
  await rename(temporary, path)

  // A title cannot introduce structural plan errors. Only verify that the
  // edited definition still loads; planning validation stays a separate gate.
  let after: Awaited<ReturnType<typeof loadFeatureBundle>>
  try {
    after = await loadFeatureBundle({ root: props.root, featureId: props.featureId })
  } catch (error) {
    const restoreTemporary = `${path}.${process.pid}.restore.tmp`
    await writeFile(restoreTemporary, source, 'utf8')
    await rename(restoreTemporary, path)
    throw error
  }

  const changedSections = changedPlanSections({
    feature: after.feature,
    snapshot: computePlanSections({ feature: before.feature }).sections,
  })
  return {
    featureId: after.feature.id,
    title: after.feature.title,
    planVersion: after.planVersion,
    changedSections,
    path,
  }
}
