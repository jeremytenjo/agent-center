export function resolvePreviewScript(props: {
  configured: string | null
  customCommand: string | null
  args: string[] | null
  port: string
  scripts: string[]
}): { script: string; command: string } | { script: null; command: null } {
  const quote = (value: string) =>
    /^[A-Za-z0-9_./:@+-]+$/.test(value) ? value : `'${value.replace(/'/g, "'\\''")}'`
  if (props.customCommand) {
    if (!props.args) return { script: null, command: null }
    return {
      script: '__preview__',
      command: [
        props.customCommand,
        ...props.args.map((arg) => arg.replaceAll('{port}', props.port)),
      ]
        .map(quote)
        .join(' '),
    }
  }
  const script = props.configured ?? (props.scripts.includes('dev') ? 'dev' : 'web')
  if (!props.scripts.includes(script)) return { script: null, command: null }
  return { script, command: `npm run ${quote(script)}` }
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
