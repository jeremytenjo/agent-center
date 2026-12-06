import { createHash } from 'node:crypto'
import { lstatSync } from 'node:fs'
import { join } from 'node:path'
import { parseDocument } from 'yaml'
import { z } from 'zod'
import {
  writingInstructions,
  writingTextLimit,
} from '../../../../../schemas/writing.schema'
import { checkContentDirectory } from '../../content/checkContentDirectory/checkContentDirectory'
import {
  contentError,
  readContentFile,
} from '../../content/contentRepository/utils/contentFiles'

import { checkWritingCredentials } from '../checkWritingCredentials/checkWritingCredentials'

export const brandGuidelinesPath = 'content/brand-guidelines.md'
const brandSchema = z.strictObject({
  schemaVersion: z.literal(1),
  instructions: writingInstructions,
})

export function readBrandGuidelines(props: { root: string }) {
  const directory = join(props.root, 'content')
  const file = join(props.root, brandGuidelinesPath)
  if (
    !checkContentDirectory({ root: props.root, path: directory }).exists ||
    !lstatSync(file, { throwIfNoEntry: false })
  )
    return { guidelines: undefined }
  const { bytes } = readContentFile({ path: file, limit: writingTextLimit })
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  const frontmatter = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text)?.[1]
  if (!frontmatter)
    contentError({ message: 'Brand guidelines require versioned YAML frontmatter.' })
  const document = parseDocument(frontmatter, { schema: 'core', uniqueKeys: true })
  if (document.errors.length)
    contentError({ message: 'Brand guidelines contain invalid YAML.' })
  let raw: unknown
  try {
    raw = document.toJS({ maxAliasCount: 0 })
  } catch {
    contentError({ message: 'Brand guidelines cannot use YAML aliases.' })
  }
  const parsed = brandSchema.safeParse(raw)
  if (!parsed.success)
    contentError({
      message:
        'Brand guidelines must define schemaVersion 1 and valid writing instructions.',
    })
  checkWritingCredentials({ value: parsed.data.instructions })
  const digest = createHash('sha256')
    .update(JSON.stringify(parsed.data.instructions))
    .digest('hex')
  return {
    guidelines: {
      path: brandGuidelinesPath,
      digest,
      instructions: parsed.data.instructions,
    },
  }
}
