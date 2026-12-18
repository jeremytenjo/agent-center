import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'

import {
  hqEntryWriteSchema,
  type HqEntryKind,
  type HqEntrySummary,
  type HqPage,
} from '../../../../schemas/hq.schema'
import { resolveHqDirectory } from '../hqDirectory/hqDirectory'
import { containedHqPath, writeFileAtomically } from '../hqFiles/hqFiles'
import { hqPageTitle, parseHqPage, serializeHqPage } from '../hqFrontMatter/hqFrontMatter'
import { readHqPage } from '../hqPages/hqPages'

export const HQ_JOURNAL_FOLDER = 'journal'

const localDate = (at: Date): string =>
  `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`

/**
 * Writes a journal entry, such as a standup, as an ordinary page at
 * `journal/<yyyy>/<mm>/<yyyy-mm-dd>-<kind>.md`. A second entry of the same kind
 * on one day gets `-2`, `-3`… instead of replacing the first.
 */
export async function writeHqEntry(props: {
  root: string
  kind: HqEntryKind
  title: string
  markdown: string
  date?: string
  job?: string
  now?: Date
}): Promise<{ page: HqPage }> {
  const input = hqEntryWriteSchema.parse({
    kind: props.kind,
    title: props.title,
    markdown: props.markdown,
    ...(props.date ? { date: props.date } : {}),
    ...(props.job ? { job: props.job } : {}),
  })
  const date = input.date ?? localDate(props.now ?? new Date())
  const [year, month] = date.split('-')
  const folder = `${HQ_JOURNAL_FOLDER}/${year}/${month}`
  const hq = await resolveHqDirectory({ root: props.root })
  const candidates = Array.from({ length: 50 }, (_, index) =>
    index === 0 ? `${date}-${input.kind}` : `${date}-${input.kind}-${index + 1}`,
  )
  const exists = await Promise.all(
    candidates.map((name) =>
      stat(join(hq.absolute, folder, `${name}.md`)).then(
        () => true,
        () => false,
      ),
    ),
  )
  const name = candidates[exists.indexOf(false)] ?? `${date}-${input.kind}-${Date.now()}`
  const id = `${folder}/${name}`
  const { absolute } = await containedHqPath({
    hqDirectory: hq.absolute,
    relativePath: `${id}.md`,
  })
  const { source } = serializeHqPage({
    frontMatter: { title: input.title, kind: input.kind, date, job: input.job },
    body: input.markdown.endsWith('\n') ? input.markdown : `${input.markdown}\n`,
  })
  await writeFileAtomically({ file: absolute, content: source })
  return readHqPage({ root: props.root, id })
}

/** Journal entries, newest first, optionally of one kind. */
export async function listHqEntries(props: {
  root: string
  kind?: HqEntryKind
  limit?: number
}): Promise<{ entries: HqEntrySummary[] }> {
  const hq = await resolveHqDirectory({ root: props.root })
  const journal = join(hq.absolute, HQ_JOURNAL_FOLDER)
  const folders = async (path: string): Promise<string[]> =>
    (await readdir(path, { withFileTypes: true }).catch(() => []))
      .filter((item) => item.isDirectory() && /^\d{2,4}$/.test(item.name))
      .map((item) => item.name)
  const years = await folders(journal)
  const months = (
    await Promise.all(
      years.map(async (year) =>
        (await folders(join(journal, year))).map((month) => `${year}/${month}`),
      ),
    )
  ).flat()
  const files = (
    await Promise.all(
      months.map(async (month) =>
        (await readdir(join(journal, month), { withFileTypes: true }).catch(() => []))
          .filter((item) => item.isFile() && /^[a-z0-9][a-z0-9-]*\.md$/.test(item.name))
          .map((item) => `${month}/${item.name.slice(0, -3)}`),
      ),
    )
  ).flat()
  const entries = await Promise.all(
    files.map(async (path): Promise<HqEntrySummary | null> => {
      const id = `${HQ_JOURNAL_FOLDER}/${path}`
      const source = await readFile(join(hq.absolute, `${id}.md`), 'utf8').catch(() => '')
      const { frontMatter, body } = parseHqPage({ source })
      const date = frontMatter.date ?? /(\d{4}-\d{2}-\d{2})/.exec(path)?.[1]
      if (!date) return null
      return {
        id,
        title: hqPageTitle({ frontMatter, body, id }).title,
        kind: frontMatter.kind ?? 'note',
        date,
        ...(frontMatter.job ? { job: frontMatter.job } : {}),
      }
    }),
  )
  const listed = entries
    .filter((entry): entry is HqEntrySummary => entry !== null)
    .filter((entry) => !props.kind || entry.kind === props.kind)
    .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
  return { entries: listed.slice(0, props.limit ?? 200) }
}
