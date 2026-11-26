import { readFile, realpath } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { parseEnv } from 'node:util'
import { readMainPreviewUrl } from '../../../core/repositories/portOwner/portOwner'
import { readProjectConfig } from '../../../core/repositories/projectConfig/projectConfig'
import { prepareMainPreviewInspector } from '../../inspector/previewPreload/previewPreload'

export async function readPreviewEnvironment(props: {
  root: string
  fallbackPreviewUrl?: string
  /** When set, the preview also gets Code Inspector (see previewPreload). */
  agentCenterUrl?: string
}): Promise<{ env: NodeJS.ProcessEnv }> {
  const result = await readProjectConfig({ root: props.root })
  const preview = result.config.preview
  let fileEnvironment: NodeJS.Dict<string> = {}
  if (preview?.envFile && result.diagnostics.length === 0) {
    if (isAbsolute(preview.envFile))
      throw new Error('The preview environment file must be inside the project.')
    const root = await realpath(props.root)
    const file = await realpath(resolve(root, preview.envFile))
    const path = relative(root, file)
    if (!path || path === '..' || path.startsWith(`..${sep}`) || isAbsolute(path))
      throw new Error('The preview environment file must be inside the project.')
    fileEnvironment = parseEnv(await readFile(file, 'utf8'))
  }
  const fallback = props.fallbackPreviewUrl ?? 'http://127.0.0.1:3000'
  const previewUrl =
    preview?.port !== undefined
      ? new URL(fallback)
      : new URL((await readMainPreviewUrl({ root: props.root, fallback })).url)
  if (preview?.port !== undefined) previewUrl.port = String(preview.port)
  const port = previewUrl.port || (previewUrl.protocol === 'https:' ? '443' : '80')
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    BROWSER: 'none',
    PORT: port,
    ...fileEnvironment,
    ...preview?.env,
  }
  if (!props.agentCenterUrl) return { env }
  try {
    const inspector = await prepareMainPreviewInspector({
      root: props.root,
      agentCenterUrl: props.agentCenterUrl,
      nodeOptions: env.NODE_OPTIONS,
    })
    if (inspector.warning) console.warn(`[agent-center] ${inspector.warning}`)
    return { env: { ...env, ...inspector.env } }
  } catch (error) {
    // The preview still starts; only inspect element is missing.
    console.warn(`[agent-center] Code Inspector was not added to the preview: ${error}`)
    return { env }
  }
}
