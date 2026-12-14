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
  if (/\.[cm]?[jt]sx?$/i.test(props.path)) {
    const typescript = /\.[cm]?tsx?$/i.test(props.path)
    const jsx = /\.[jt]sx$/i.test(props.path)
    return {
      label: typescript
        ? jsx
          ? 'TypeScript JSX'
          : 'TypeScript'
        : jsx
          ? 'JavaScript JSX'
          : 'JavaScript',
      extensions: [javascript({ typescript, jsx })],
    }
  }
  if (/\.json[c5]?$/i.test(props.path)) return { label: 'JSON', extensions: [json()] }
  if (/\.ya?ml$/i.test(props.path)) return { label: 'YAML', extensions: [yaml()] }
  if (/\.toml$/i.test(props.path))
    return { label: 'TOML', extensions: [StreamLanguage.define(toml)] }
  if (
    /\.(?:sh|bash|zsh|env)$/i.test(props.path) ||
    /(?:^|\/)\.env(?:\.[^/]+)?$/i.test(props.path)
  )
    return { label: 'Shell', extensions: [StreamLanguage.define(shell)] }
  if (/\.html?$/i.test(props.path)) return { label: 'HTML', extensions: [html()] }
  if (/\.(?:css|scss|less)$/i.test(props.path))
    return { label: 'CSS', extensions: [css()] }
  if (/\.mdx?$/i.test(props.path))
    return {
      label: /\.mdx$/i.test(props.path) ? 'MDX' : 'Markdown',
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
  if (/\.py$/i.test(props.path)) return { label: 'Python', extensions: [python()] }
  return { label: 'Plain text', extensions: [] }
}
