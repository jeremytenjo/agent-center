import { readFile, realpath } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { parseEnv } from 'node:util'
import { readProjectConfig } from '../../../core/repositories/projectConfig/projectConfig'

export async function readPreviewEnvironment(props: {
  root: string
}): Promise<{ env: NodeJS.ProcessEnv }> {
  const result = await readProjectConfig({ root: props.root })
  if (result.diagnostics.length) throw new Error(result.diagnostics[0]!.message)
  const preview = result.config.preview
  let fileEnvironment: NodeJS.Dict<string> = {}
  if (preview?.envFile) {
    if (isAbsolute(preview.envFile))
      throw new Error('The preview environment file must be inside the project.')
    const root = await realpath(props.root)
    const file = await realpath(resolve(root, preview.envFile))
    const path = relative(root, file)
    if (!path || path === '..' || path.startsWith(`..${sep}`) || isAbsolute(path))
      throw new Error('The preview environment file must be inside the project.')
    fileEnvironment = parseEnv(await readFile(file, 'utf8'))
  }
  return { env: { ...process.env, BROWSER: 'none', ...fileEnvironment, ...preview?.env } }
}
