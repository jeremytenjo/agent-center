import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { readFile, realpath } from 'node:fs/promises'
import { parseEnv } from 'node:util'

import { readProjectConfig } from '../../../../../core/repositories/projectConfig/projectConfig'

type PreviewConfig = NonNullable<
  Awaited<ReturnType<typeof readProjectConfig>>['config']['preview']
>

export type PreviewLaunch = {
  command: string
  args: string[]
  script?: string
  previewConfig?: PreviewConfig
  /** The env file's variables followed by preview.env. */
  environment: Record<string, string>
}

/**
 * The command that starts a project's preview server on a port, from
 * preview in agent-center.config.ts or the package's web or dev script.
 */
export async function resolvePreviewLaunch(props: {
  root: string
  projectRoot?: string
  port: number
}): Promise<PreviewLaunch> {
  const { port } = props
  const projectConfig = await readProjectConfig({ root: props.root })
  if (projectConfig.diagnostics.length > 0)
    throw new Error(projectConfig.diagnostics[0]!.message)
  const previewConfig = projectConfig.config.preview
  const manifest = await readManifest(props.root)
  const packageScript = manifest.scripts?.web
    ? 'web'
    : manifest.scripts?.dev
      ? 'dev'
      : undefined
  const script = previewConfig?.npmScript ?? previewConfig?.script ?? packageScript
  if (previewConfig?.command) {
    if (!previewConfig.args)
      throw new Error('Set preview.command and preview.args together.')
  } else if (script) {
    if (!manifest.scripts?.[script])
      throw new Error(
        `Add the ${script} script to package.json or set preview.command in agent-center.config.ts.`,
      )
  } else
    throw new Error(
      'Configure preview in agent-center.config.ts or add a web or dev script to package.json.',
    )
  const command = previewConfig?.command ?? 'npm'
  const args = previewConfig?.command
    ? previewConfig.args!.map((arg) => arg.replaceAll('{port}', String(port)))
    : previewConfig?.npmScript
      ? ['run', script!]
      : ['run', script!, '--', '--port', String(port)]
  const fileEnvironment =
    previewConfig?.envFile !== undefined
      ? await readPreviewEnvFile({
          projectRoot: props.projectRoot ?? props.root,
          envFile: previewConfig.envFile,
        })
      : {}
  return {
    command,
    args,
    script,
    previewConfig,
    environment: {
      ...(fileEnvironment as Record<string, string>),
      ...(previewConfig?.env as Record<string, string> | undefined),
    },
  }
}

async function readManifest(root: string): Promise<{ scripts?: Record<string, string> }> {
  return readFile(join(root, 'package.json'), 'utf8')
    .then((value) => JSON.parse(value) as { scripts?: Record<string, string> })
    .catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return {}
      throw error
    })
}

/** Reads preview.envFile, which must resolve inside the project. */
async function readPreviewEnvFile(props: {
  projectRoot: string
  envFile: string
}): Promise<NodeJS.Dict<string>> {
  if (isAbsolute(props.envFile))
    throw new Error('Set preview.envFile to a relative path inside the project.')
  const projectDirectory = await realpath(props.projectRoot)
  const environmentFile = await realpath(resolve(projectDirectory, props.envFile)).catch(
    () => {
      throw new Error(`The preview environment file was not found: ${props.envFile}.`)
    },
  )
  const relativeFile = relative(projectDirectory, environmentFile)
  if (
    !relativeFile ||
    relativeFile === '..' ||
    relativeFile.startsWith(`..${sep}`) ||
    isAbsolute(relativeFile)
  )
    throw new Error('The environment file must be inside the project.')
  return parseEnv(await readFile(environmentFile, 'utf8'))
}
