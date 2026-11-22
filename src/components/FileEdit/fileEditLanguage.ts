import { StreamLanguage, type Language } from '@codemirror/language'
import { javascript } from '@codemirror/lang-javascript'
import { json } from '@codemirror/lang-json'
import { html } from '@codemirror/lang-html'
import { css } from '@codemirror/lang-css'
import { markdown } from '@codemirror/lang-markdown'
import { python } from '@codemirror/lang-python'
import { yaml, yamlFrontmatter } from '@codemirror/lang-yaml'
import { toml } from '@codemirror/legacy-modes/mode/toml'
import { shell } from '@codemirror/legacy-modes/mode/shell'

const markdownCodeLanguages = new Map<string, Language>([
  ['js', javascript({ jsx: true }).language],
  ['javascript', javascript({ jsx: true }).language],
  ['jsx', javascript({ jsx: true }).language],
  ['ts', javascript({ typescript: true }).language],
  ['typescript', javascript({ typescript: true }).language],
  ['tsx', javascript({ typescript: true, jsx: true }).language],
  ['json', json().language],
  ['html', html().language],
  ['css', css().language],
  ['python', python().language],
  ['py', python().language],
  ['yaml', yaml().language],
  ['yml', yaml().language],
  ['toml', StreamLanguage.define(toml)],
  ['bash', StreamLanguage.define(shell)],
  ['sh', StreamLanguage.define(shell)],
  ['shell', StreamLanguage.define(shell)],
])

export function fileEditLanguage(props: { path: string }) {
  if (/\.[cm]?[jt]sx?$/i.test(props.path))
    return {
      extensions: [
        javascript({
          typescript: /\.[cm]?tsx?$/i.test(props.path),
          jsx: /\.[jt]sx$/i.test(props.path),
        }),
      ],
    }
  if (/\.json$/i.test(props.path)) return { extensions: [json()] }
  if (/\.toml$/i.test(props.path)) return { extensions: [StreamLanguage.define(toml)] }
  if (/\.html?$/i.test(props.path)) return { extensions: [html()] }
  if (/\.css$/i.test(props.path)) return { extensions: [css()] }
  if (/\.mdx?$/i.test(props.path))
    return {
      extensions: [
        yamlFrontmatter({
          content: markdown({
            codeLanguages: (info) =>
              markdownCodeLanguages.get(info.trim().split(/\s+/)[0]!.toLowerCase()) ??
              null,
          }),
        }),
      ],
    }
  if (/\.py$/i.test(props.path)) return { extensions: [python()] }
  return { extensions: [] }
}
