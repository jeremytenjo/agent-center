import {
  readProjectFile,
  resolveProjectFile,
  saveProjectFile,
} from '../../core/repositories/projectFiles/projectFiles'

import { formatProjectSource } from '../../core/formatting/formatProjectSource'
import {
  detectProjectLinter,
  resolveLinterExecutable,
  type ProjectLinterChoice,
} from './detectProjectLinter/detectProjectLinter'

import { diagnoseTypeScriptFile } from './projectTypeScriptService/projectTypeScriptService'
import { lintWithOxlint } from './oxlintSession/oxlintSession'
import { lintWithEslint, lintWithBiome } from './projectLinters/projectLinters'
import type { Diagnostic } from './fileEditingShared/fileEditingShared'

export async function formatAndSaveProjectFile(props: {
  root: string
  path: string
  text: string
  version: string
}) {
  await resolveProjectFile({ root: props.root, path: props.path })
  const formatted = await formatProjectSource({
    root: props.root,
    path: props.path,
    text: props.text,
  })
  // The editor reports a broken formatter setup instead of saving unformatted.
  if (
    !formatted.formatted &&
    (formatted.reason === 'not-installed' || formatted.reason === 'failed')
  )
    throw new Error(formatted.message)
  const text = formatted.text
  const result = await saveProjectFile({
    root: props.root,
    path: props.path,
    text,
    version: props.version,
  })
  return { ...result, text }
}

export async function formatProjectFileText(props: {
  root: string
  path: string
  text: string
}): Promise<string> {
  await resolveProjectFile({ root: props.root, path: props.path })
  const formatted = await formatProjectSource(props)
  if (
    !formatted.formatted &&
    (formatted.reason === 'not-installed' || formatted.reason === 'failed')
  )
    throw new Error(formatted.message)
  return formatted.text
}

async function lintProjectDocument(props: {
  root: string
  path: string
  target: string
  text: string
  linter: ProjectLinterChoice
}): Promise<Diagnostic[]> {
  const executable = resolveLinterExecutable({
    root: props.root,
    name: props.linter.name,
  })
  if (!executable)
    throw new Error(
      `Linting is configured with ${props.linter.name}, but its CLI is not installed in this project.`,
    )
  if (props.linter.name === 'eslint')
    return lintWithEslint({
      root: props.root,
      target: props.target,
      text: props.text,
      executable,
      configPath: props.linter.configPath,
    })
  if (props.linter.name === 'biome')
    return lintWithBiome({
      root: props.root,
      path: props.path,
      text: props.text,
      executable,
      configPath: props.linter.configPath,
    })
  return lintWithOxlint({
    root: props.root,
    target: props.target,
    text: props.text,
    executable,
  })
}

export async function diagnoseProjectFile(props: {
  root: string
  path: string
  text: string
}) {
  const { target } = await resolveProjectFile({ root: props.root, path: props.path })
  await readProjectFile({ root: props.root, path: props.path })
  const diagnostics: Diagnostic[] = []
  const tasks: { name: string; optional?: boolean; promise: Promise<void> }[] = []
  if (/\.[cm]?[jt]sx?$/i.test(props.path)) {
    tasks.push({
      name: 'TypeScript',
      promise: diagnoseTypeScriptFile({
        root: props.root,
        path: props.path,
        text: props.text,
      }).then((result) => {
        diagnostics.push(...result)
      }),
    })
    const { linter } = detectProjectLinter({ root: props.root, target })
    tasks.push({
      name: linter.name,
      optional: linter.source === 'fallback',
      promise: lintProjectDocument({
        root: props.root,
        path: props.path,
        target,
        text: props.text,
        linter,
      }).then((result) => {
        diagnostics.push(...result)
      }),
    })
  }
  const results = await Promise.allSettled(tasks.map((task) => task.promise))
  const unavailableSources = tasks
    .filter((task, index) => !task.optional && results[index]?.status === 'rejected')
    .map((task) => task.name)
  return {
    diagnostics: diagnostics.map((diagnostic) => ({
      ...diagnostic,
      from: props.text.slice(0, diagnostic.from).replace(/\r\n/g, '\n').length,
      to: props.text.slice(0, diagnostic.to).replace(/\r\n/g, '\n').length,
    })),
    unavailable: unavailableSources.length > 0,
    unavailableSources,
  }
}
