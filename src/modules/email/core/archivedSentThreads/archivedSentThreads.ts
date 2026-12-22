import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { z } from 'zod'

/**
 * Threads the person archived that have no INBOX label to remove. The inbox
 * lists a thread you started and nobody answered yet, and Gmail never puts
 * such a thread in its inbox, so archiving one changes nothing in Gmail. This
 * local list keeps it out of the inbox until a reply arrives (Gmail labels
 * the reply INBOX) or the person moves it back.
 */
const archivedSentSchema = z.object({
  schemaVersion: z.literal(1),
  accounts: z.record(z.string(), z.array(z.string())),
})

type ArchivedSent = z.infer<typeof archivedSentSchema>

/** Ids kept per account; the oldest fall off, long out of the inbox's first pages. */
const PER_ACCOUNT_LIMIT = 2000

const storeFile = (props: { root: string }): string =>
  join(props.root, '.agent-center', 'email-archived-sent.json')

async function readStore(props: { root: string }): Promise<ArchivedSent> {
  try {
    const parsed = archivedSentSchema.safeParse(
      JSON.parse(await readFile(storeFile(props), 'utf8')),
    )
    if (parsed.success) return parsed.data
  } catch {
    // Missing or unreadable: nothing archived locally yet.
  }
  return { schemaVersion: 1, accounts: {} }
}

async function writeStore(props: { root: string; store: ArchivedSent }): Promise<void> {
  const file = storeFile(props)
  await mkdir(join(props.root, '.agent-center'), { recursive: true })
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`
  await writeFile(temp, `${JSON.stringify(props.store, null, 2)}\n`, 'utf8')
  await rename(temp, file)
}

let writes: Promise<unknown> = Promise.resolve()

/** The thread ids archived locally for one account. */
export async function readArchivedSentThreads(props: {
  root: string
  accountId: string
}): Promise<ReadonlySet<string>> {
  const store = await readStore(props)
  return new Set(store.accounts[props.accountId] ?? [])
}

/** Records or clears a thread's local archive, one write at a time. */
export function setArchivedSentThread(props: {
  root: string
  accountId: string
  threadId: string
  archived: boolean
}): Promise<void> {
  const next = writes.then(async () => {
    const store = await readStore(props)
    const ids = (store.accounts[props.accountId] ?? []).filter(
      (id) => id !== props.threadId,
    )
    if (props.archived) ids.push(props.threadId)
    if (ids.length > 0) store.accounts[props.accountId] = ids.slice(-PER_ACCOUNT_LIMIT)
    else delete store.accounts[props.accountId]
    await writeStore({ root: props.root, store })
  })
  writes = next.catch(() => undefined)
  return next
}
