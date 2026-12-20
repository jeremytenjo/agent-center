import { ShareMenu, type BrowserWindow } from 'electron'
import { mkdir, mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'

const shareLifetimeMs = 60 * 60 * 1000

/** macOS needs a local file for the native share menu. Keep copies private and
 * around long enough for the chosen sharing service to consume them. */
export async function shareFile(props: {
  directory: string
  window: BrowserWindow
  filename: string
  bytes: ArrayBuffer
}): Promise<void> {
  if (process.platform !== 'darwin')
    throw new Error('Native file sharing is unavailable.')
  const root = join(props.directory, 'shared-files')
  await mkdir(root, { recursive: true, mode: 0o700 })
  await Promise.all(
    (await readdir(root, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory() && entry.name.startsWith('share-'))
      .map(async (entry) => {
        const directory = join(root, entry.name)
        const info = await stat(directory).catch(() => null)
        if (info && Date.now() - info.mtimeMs > shareLifetimeMs)
          await rm(directory, { recursive: true, force: true }).catch(() => undefined)
      }),
  )
  const folder = await mkdtemp(join(root, 'share-'))
  const name = basename(props.filename.replaceAll('\\', '/')).replace(
    // eslint-disable-next-line no-control-regex -- keep untrusted attachment names safe for filesystem display
    /[\u0000-\u001f\u007f]/g,
    '',
  )
  const path = join(folder, name && name !== '.' && name !== '..' ? name : 'attachment')
  try {
    await writeFile(path, Buffer.from(props.bytes), { mode: 0o600, flag: 'wx' })
    if (props.window.isDestroyed()) throw new Error('The sharing window was closed.')
    const menu = new ShareMenu({ filePaths: [path] })
    menu.popup({ window: props.window })
    setTimeout(
      () => void rm(folder, { recursive: true, force: true }).catch(() => undefined),
      shareLifetimeMs,
    ).unref()
  } catch (error) {
    await rm(folder, { recursive: true, force: true }).catch(() => undefined)
    throw error
  }
}
