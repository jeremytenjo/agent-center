export function resolvePreviewScript(props: {
  configured: string | null
  customCommand: string | null
  args: string[] | null
  port: string
  scripts: string[]
  /** False when the project has no package.json, so no npm script is asked for. */
  hasPackageJson?: boolean
}):
  | { script: string; command: string; error: null; fix: null }
  /** Nothing to start: the preview waits for a server the project runs itself. */
  | { script: null; command: null; error: null; fix: null }
  | {
      script: null
      command: null
      error: string
      /** `npm-script` when choosing a package.json script would fix the error. */
      fix: 'npm-script' | null
    } {
  const quote = (value: string) =>
    /^[A-Za-z0-9_./:@+-]+$/.test(value) ? value : `'${value.replace(/'/g, "'\\''")}'`
  if (props.customCommand) {
    if (!props.args) {
      return {
        script: null,
        command: null,
        error: 'Set preview.command and preview.args together in Project settings.',
        fix: null,
      }
    }
    return {
      script: '__preview__',
      command: [
        props.customCommand,
        ...props.args.map((arg) => arg.replaceAll('{port}', props.port)),
      ]
        .map(quote)
        .join(' '),
      error: null,
      fix: null,
    }
  }
  const configured = props.configured?.trim() ?? ''
  if (!configured && props.hasPackageJson === false)
    return { script: null, command: null, error: null, fix: null }
  if (!configured) {
    return {
      script: null,
      command: null,
      error:
        'Set the preview npm script in Project settings before starting the dev server.',
      fix: 'npm-script',
    }
  }
  if (!props.scripts.includes(configured)) {
    return {
      script: null,
      command: null,
      error: `The preview script “${configured}” is not in package.json. Update it in Project settings.`,
      fix: 'npm-script',
    }
  }
  return {
    script: configured,
    command: `npm run ${quote(configured)}`,
    error: null,
    fix: null,
  }
}

export type PreviewStatus = 'checking' | 'running' | 'unavailable'

/**
 * The project preview is only started when nothing already serves its URL. A
 * second dev server loses the port to the running one (Expo then asks whether to
 * move to another port while the preview stays pointed at the first server), so
 * an already serving project reuses that process instead.
 */
export function shouldStartPreview(props: {
  status: PreviewStatus
  devRunning: boolean
}): boolean {
  return props.status === 'unavailable' && !props.devRunning
}
