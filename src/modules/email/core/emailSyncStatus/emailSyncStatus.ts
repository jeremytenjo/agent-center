import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'

const statusSchema = z.object({
  checkedAt: z.string(),
  accounts: z.array(z.object({ id: z.string(), error: z.string().optional() })),
})
export type EmailSyncStatus = z.infer<typeof statusSchema>
const file = (root: string) => join(root, '.agent-center', 'email-sync-status.json')

/** The last actual email notification sync, without message or credential data. */
export async function readEmailSyncStatus(props: {
  root: string
}): Promise<{ status: EmailSyncStatus | null }> {
  const raw = await readFile(file(props.root), 'utf8').catch(() => null)
  if (!raw) return { status: null }
  try {
    return { status: statusSchema.parse(JSON.parse(raw)) }
  } catch {
    return { status: null }
  }
}

export async function writeEmailSyncStatus(props: {
  root: string
  status: EmailSyncStatus
}): Promise<void> {
  const target = file(props.root)
  const temporary = `${target}.${randomUUID()}.tmp`
  await mkdir(join(props.root, '.agent-center'), { recursive: true, mode: 0o700 })
  await writeFile(temporary, JSON.stringify(statusSchema.parse(props.status)), {
    mode: 0o600,
  })
  await rename(temporary, target)
}
