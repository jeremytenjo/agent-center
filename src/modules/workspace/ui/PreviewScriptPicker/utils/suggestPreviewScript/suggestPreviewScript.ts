/** Script names that usually start a project's development server, best first. */
const likelyDevScripts = ['dev', 'start', 'web', 'serve', 'preview']

/**
 * The package.json script to preselect for the preview: the current choice when
 * it still exists, else the first conventional dev script, else the first one.
 */
export function suggestPreviewScript(props: {
  scripts: string[]
  current: string | null
}): { script: string | null } {
  if (props.current && props.scripts.includes(props.current))
    return { script: props.current }
  const likely = likelyDevScripts.find((name) => props.scripts.includes(name))
  return { script: likely ?? props.scripts[0] ?? null }
}
