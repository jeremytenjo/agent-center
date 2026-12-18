import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { hqIndexSchema, type HqIndex } from '../../../../schemas/hq.schema'
import { writeFileAtomically } from '../hqFiles/hqFiles'

const INDEX_FILE = 'hq.json'

/** Reads `hq/hq.json`; a missing or unreadable file is an empty index. */
export async function readHqIndex(props: { hqDirectory: string }): Promise<{
  index: HqIndex
}> {
  const text = await readFile(join(props.hqDirectory, INDEX_FILE), 'utf8').catch(
    () => null,
  )
  if (!text) return { index: { order: {} } }
  try {
    const parsed = hqIndexSchema.safeParse(JSON.parse(text))
    return { index: parsed.success ? parsed.data : { order: {} } }
  } catch {
    return { index: { order: {} } }
  }
}

export async function writeHqIndex(props: {
  hqDirectory: string
  index: HqIndex
}): Promise<{ index: HqIndex }> {
  const index = hqIndexSchema.parse(props.index)
  await writeFileAtomically({
    file: join(props.hqDirectory, INDEX_FILE),
    content: `${JSON.stringify(index, null, 2)}\n`,
  })
  return { index }
}

/** Changes the index under one read-modify-write, so two saves never lose a key. */
export async function updateHqIndex(props: {
  hqDirectory: string
  update: (index: HqIndex) => HqIndex
}): Promise<{ index: HqIndex }> {
  const previous = pending.get(props.hqDirectory) ?? Promise.resolve()
  const next = previous.then(async () => {
    const { index } = await readHqIndex({ hqDirectory: props.hqDirectory })
    return writeHqIndex({ hqDirectory: props.hqDirectory, index: props.update(index) })
  })
  pending.set(
    props.hqDirectory,
    next.then(
      () => undefined,
      () => undefined,
    ),
  )
  return next
}

const pending = new Map<string, Promise<void>>()
