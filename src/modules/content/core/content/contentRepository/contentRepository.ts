import { lstatSync, readdirSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

import { z } from 'zod'
import {
  contentCategorySchema,
  type ContentCategory,
  type ContentDiagnostic,
} from '../../../../../schemas/content.schema'
import { featureIdSchema } from '../../../../../schemas/ids'
import { enforceFeatureScope } from '../../../../../core/features/loadFeatureBundle/loadFeatureBundle'
import { resolveFeaturesRoot } from '../../../../../core/repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import { ERROR_CODES } from '../../../../../core/errors/AgentCenterError'
import { checkContentDirectory } from '../checkContentDirectory/checkContentDirectory'
import { contentError, readContentFile } from './utils/contentFiles'
import {
  checkMediaBytes,
  digestContent,
  markdownLimit,
  markdownMedia,
  mediaFormat,
  mediaLimit,
  mediaWarning,
  readMarkdown,
} from './utils/contentMarkdown'
import { readBoundFeature } from '../../../../../core/runtime/boundFeature/boundFeature'
import { contentMutationSchema } from './contentMutationSchemas/contentMutationSchemas'
import { entryNameSchema } from './contentMutationSchemas/contentMutationSchemas'
export type ContentMutation = z.input<typeof contentMutationSchema>
export type ContentLayout = Awaited<ReturnType<typeof resolveFeaturesRoot>>
export type ContentCandidate = {
  path: string
  featureId?: string
  category: ContentCategory
}
type ContentMedia = { name: string; size: number; lfsPointer: boolean }
const categories = contentCategorySchema.options

export function contentPath(props: { root: string; path: string }) {
  return { path: relative(props.root, props.path).split(sep).join('/') }
}

export function ownerPath(props: {
  layout: ContentLayout
  featureId?: string
  category: ContentCategory
}) {
  if (props.featureId) {
    enforceFeatureScope({ featureId: props.featureId })
    const owner = join(props.layout.featuresRoot, featureIdSchema.parse(props.featureId))
    if (
      !checkContentDirectory({ root: props.layout.root, path: owner }).exists ||
      !['feature.ts', 'index.ts'].some((name) =>
        lstatSync(join(owner, name), { throwIfNoEntry: false })?.isFile(),
      )
    )
      contentError({
        message: `Feature "${props.featureId}" needs an existing feature.ts or index.ts.`,
        code: ERROR_CODES.featureNotFound,
      })
    return { path: join(owner, 'content', props.category) }
  }
  if (readBoundFeature().featureId)
    contentError({
      message: 'Use the bound feature as content owner.',
      code: ERROR_CODES.featureScope,
    })
  return { path: join(props.layout.root, 'content', props.category) }
}

export function discoverContent(props: { layout: ContentLayout; featureId?: string }) {
  const entries: ContentCandidate[] = []
  const diagnostics: ContentDiagnostic[] = []
  const report = (path: string, error: unknown) =>
    diagnostics.push({
      path: contentPath({ root: props.layout.root, path }).path,
      message: error instanceof Error ? error.message : 'Could not read content.',
      severity: 'error',
    })
  const bound = readBoundFeature().featureId
  const featureId = props.featureId ?? bound
  const scan = (id?: string) =>
    categories.forEach((category) => {
      let path = props.layout.featuresRoot
      try {
        path = ownerPath({ layout: props.layout, featureId: id, category }).path
        if (!checkContentDirectory({ root: props.layout.root, path }).exists) return
        readdirSync(path, { withFileTypes: true }).forEach((entry) => {
          if (entry.name === '.DS_Store' || entry.name === '.gitkeep') return
          if (/^\.ac-(?:create|remove)-[0-9a-f-]{36}$/.test(entry.name)) {
            report(
              join(path, entry.name),
              new Error(
                'An interrupted content operation left this directory. Inspect its files before removing or recovering it.',
              ),
            )
            return
          }
          if (!entry.isDirectory() || !entryNameSchema.safeParse(entry.name).success) {
            report(
              join(path, entry.name),
              new Error(
                'Use an entry directory with a portable name containing index.md.',
              ),
            )
            return
          }
          entries.push({ path: join(path, entry.name), featureId: id, category })
        })
      } catch (error) {
        report(path, error)
      }
    })
  if (featureId) scan(featureId)
  else {
    scan()
    try {
      if (
        checkContentDirectory({
          root: props.layout.root,
          path: props.layout.featuresRoot,
        }).exists
      )
        readdirSync(props.layout.featuresRoot, { withFileTypes: true }).forEach(
          (entry) => {
            if (!featureIdSchema.safeParse(entry.name).success) return
            const path = join(props.layout.featuresRoot, entry.name)
            if (entry.isSymbolicLink()) {
              report(path, new Error('Feature content requires a real directory.'))
              return
            }
            if (
              entry.isDirectory() &&
              ['feature.ts', 'index.ts'].some((name) =>
                lstatSync(join(path, name), { throwIfNoEntry: false })?.isFile(),
              )
            )
              scan(entry.name)
          },
        )
    } catch (error) {
      report(props.layout.featuresRoot, error)
    }
  }
  return { entries, diagnostics }
}

export function inspectContentFiles(props: {
  layout: ContentLayout
  entry: ContentCandidate
}) {
  const path = props.entry.path
  checkContentDirectory({ root: props.layout.root, path })
  const files = readdirSync(path)
    .sort()
    .filter((name) => name !== '.DS_Store')
    .map((name) => ({ name, info: lstatSync(join(path, name), { bigint: true }) }))
  const stamp = digestContent({
    bytes: JSON.stringify(
      files
        .filter(({ name }) => !/^\.ac-write-[0-9a-f-]{36}$/.test(name))
        .map(({ name, info }) => [
          name,
          ...[
            info.dev,
            info.ino,
            info.mode,
            info.nlink,
            info.size,
            info.mtimeNs,
            info.ctimeNs,
          ].map(String),
        ]),
    ),
  }).fingerprint
  return { files, stamp }
}

export function loadContentDirectory(props: {
  layout: ContentLayout
  entry: ContentCandidate
  inspection?: ReturnType<typeof inspectContentFiles>
}) {
  const path = contentPath({ root: props.layout.root, path: props.entry.path }).path
  const inspection = props.inspection ?? inspectContentFiles(props)
  const diagnostics: ContentDiagnostic[] = []
  const media: ContentMedia[] = []
  const report = (
    name: string,
    message: string,
    severity: ContentDiagnostic['severity'] = 'error',
  ) => diagnostics.push({ path: path + '/' + name, message, severity })
  inspection.files.forEach(({ name, info }) => {
    if (name === 'index.md') return
    if (/^\.ac-write-[0-9a-f-]{36}$/.test(name)) {
      report(
        name,
        'An interrupted write may have left this staging file. Inspect it before recovering or removing it.',
        'warning',
      )
      return
    }
    if (!info.isFile() || info.nlink !== 1n || !mediaFormat({ name }).supported) {
      report(name, 'Use a supported, colocated regular media file without hard links.')
      return
    }
    const size = Number(info.size)
    const file = join(props.entry.path, name)
    let pointerSize: number | undefined
    if (size <= mediaLimit) {
      const { bytes } = readContentFile({ path: file, limit: mediaLimit, prefix: 1024 })
      const match =
        size < 1024
          ? /^version https:\/\/git-lfs.github.com\/spec\/v1\r?\noid sha256:[a-f0-9]{64}\r?\nsize (\d+)\s*$/.exec(
              bytes.toString('utf8'),
            )
          : null
      if (match && Number.isSafeInteger(Number(match[1]))) pointerSize = Number(match[1])
      else {
        try {
          checkMediaBytes({ name, bytes })
        } catch (error) {
          report(name, error instanceof Error ? error.message : 'Invalid file signature.')
        }
      }
    }
    media.push({ name, size: pointerSize ?? size, lfsPointer: pointerSize !== undefined })
    if (!pointerSize && size > mediaLimit)
      report(
        name,
        'File exceeds 100 MiB. Use a smaller asset or materialize large media through an existing Git LFS workflow.',
      )
    else if ((pointerSize ?? size) >= mediaWarning)
      report(
        name,
        'Large media can grow Git history. Check the repository’s Git LFS tracking and hosting limits before committing.',
        'warning',
      )
  })
  let document: ReturnType<typeof readMarkdown> | undefined
  try {
    const { bytes } = readContentFile({
      path: join(props.entry.path, 'index.md'),
      limit: markdownLimit,
    })
    document = readMarkdown({ bytes, category: props.entry.category })
    const { references, issues } = markdownMedia({ body: document.body })
    issues.forEach((issue) => report('index.md', issue))
    const names = new Set(media.map((item) => item.name))
    const referenced = new Set([
      ...references.map((item) => item.name),
      ...document.metadata.media.map((item) => item.path),
    ])
    media
      .filter((item) => !referenced.has(item.name))
      .forEach((item) =>
        report(
          item.name,
          'Unreferenced attachment. It may have been imported without a reference or left by an interrupted rename. Review before removing it.',
          'warning',
        ),
      )
    referenced.forEach((name) => {
      if (!names.has(name))
        report(
          'index.md',
          `Referenced media "${name}" is missing or unsafe. Add the file or correct the reference.`,
        )
    })
  } catch (error) {
    report(
      'index.md',
      error instanceof Error ? error.message : 'Could not read index.md.',
    )
  }
  const token =
    document &&
    digestContent({
      bytes: JSON.stringify([document.fingerprint, inspection.stamp, path]),
    }).fingerprint
  return { path, document, media, diagnostics, token }
}
