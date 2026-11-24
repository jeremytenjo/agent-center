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
