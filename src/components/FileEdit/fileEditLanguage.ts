import { StreamLanguage } from '@codemirror/language'
import { javascript } from '@codemirror/lang-javascript'
import { json } from '@codemirror/lang-json'
import { html } from '@codemirror/lang-html'
import { css } from '@codemirror/lang-css'
import { markdown } from '@codemirror/lang-markdown'
import { python } from '@codemirror/lang-python'
import { toml } from '@codemirror/legacy-modes/mode/toml'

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
  if (/\.mdx?$/i.test(props.path)) return { extensions: [markdown()] }
  if (/\.py$/i.test(props.path)) return { extensions: [python()] }
  return { extensions: [] }
}
