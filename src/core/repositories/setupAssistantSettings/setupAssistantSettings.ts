import { constants } from 'node:fs'
import { lstat, mkdir, open, realpath, rename, unlink, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import {
  setupAssistantSettingsSchema,
  type SetupAssistantSettings,
} from '../../../schemas/setupAssistantSettings.schema'

async function settingsDirectory(props: {
  root: string
  create: boolean
}): Promise<{ directory: string }> {
  const root = await realpath(props.root)
  const directory = join(root, '.feature-manager')
  if (props.create) await mkdir(directory, { recursive: true, mode: 0o700 })
  const info = await lstat(directory)
  if (info.isSymbolicLink() || !info.isDirectory())
    throw new Error('Project settings directory must be inside the project.')
  return { directory }
}

export async function readSetupAssistantSettings(props: {
  root: string
}): Promise<SetupAssistantSettings> {
  try {
    const { directory } = await settingsDirectory({ root: props.root, create: false })
    const file = await open(
      join(directory, 'setup-assistant.json'),
      constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0),
    )
    try {
      return setupAssistantSettingsSchema.parse(JSON.parse(await file.readFile('utf8')))
    } finally {
      await file.close()
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { visible: null }
    throw error
  }
}

export async function writeSetupAssistantSettings(props: {
  root: string
  visible: boolean
}): Promise<SetupAssistantSettings> {
  const settings = setupAssistantSettingsSchema.parse({ visible: props.visible })
  const { directory } = await settingsDirectory({ root: props.root, create: true })
  const file = join(directory, 'setup-assistant.json')
  const temporary = `${file}.${randomUUID()}.tmp`
  try {
    await writeFile(temporary, `${JSON.stringify(settings, null, 2)}\n`, {
      mode: 0o600,
      flag: 'wx',
    })
    await rename(temporary, file)
  } finally {
    await unlink(temporary).catch(() => undefined)
  }
  return settings
}
