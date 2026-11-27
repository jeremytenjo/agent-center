/**
 * The project a launch asks to open: `--project=<path>`, or `--project <path>`
 * on a first launch. A second launch reaches the running app through
 * Chromium, which moves switches ahead of plain arguments, so only the `=`
 * form survives that hand-off reliably.
 */
export function projectArgument(props: { argv: string[] }): string | undefined {
  for (const arg of props.argv)
    if (arg.startsWith('--project=')) return arg.slice('--project='.length) || undefined
  const index = props.argv.indexOf('--project')
  const next = index < 0 ? undefined : props.argv[index + 1]
  return next && !next.startsWith('-') ? next : undefined
}
