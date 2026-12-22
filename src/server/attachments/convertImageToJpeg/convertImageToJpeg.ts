import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)

/**
 * Converts an image the browser cannot show (HEIC from Messages or Photos, TIFF)
 * to JPEG with macOS `sips`, so chats can preview it and models can read it.
 */
export async function convertImageToJpeg(props: { data: Buffer }): Promise<Buffer> {
  if (process.platform !== 'darwin') throw new Error('Image conversion needs macOS.')
  const work = await mkdtemp(join(tmpdir(), 'agent-center-image-'))
  try {
    const input = join(work, 'input')
    const output = join(work, 'output.jpg')
    await writeFile(input, props.data)
    await run('/usr/bin/sips', ['-s', 'format', 'jpeg', input, '--out', output], {
      timeout: 30_000,
    })
    return await readFile(output)
  } finally {
    await rm(work, { recursive: true, force: true })
  }
}
