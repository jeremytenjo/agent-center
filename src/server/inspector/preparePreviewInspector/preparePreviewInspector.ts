import { createEditorHelper } from '../createEditorHelper/createEditorHelper'
import {
  detectPreviewFramework,
  type PreviewFramework,
} from '../detectPreviewFramework/detectPreviewFramework'
import { prepareMetroInspector } from '../prepareMetroInspector/prepareMetroInspector'
import { prepareViteInspector } from '../prepareViteInspector/prepareViteInspector'

/**
 * Prepare the environment for the preview process. Only adapters that can be
 * injected from outside the project are wired here; every framework is still
 * detected so unsupported ones can be reported clearly.
 */
export function preparePreviewInspector(props: {
  root: string
  agentCenterUrl: string
  script?: string | null
  custom?: boolean
}): {
  framework: PreviewFramework
  env: Record<string, string>
  args?: string[]
  warning?: string
} {
  const { framework } = detectPreviewFramework({ root: props.root })
  const { path } = createEditorHelper()
  const base = {
    AGENT_CENTER_INSPECTOR_URL: props.agentCenterUrl,
    CODE_EDITOR: path,
  }
  if (framework === 'expo') {
    const metro = prepareMetroInspector({
      root: props.root,
      agentCenterUrl: props.agentCenterUrl,
      editorPath: path,
    })
    return {
      framework,
      env: metro.env,
      ...(metro.warning ? { warning: metro.warning } : {}),
    }
  }
  if (framework === 'vite') {
    const vite = prepareViteInspector({
      root: props.root,
      agentCenterUrl: props.agentCenterUrl,
      editorPath: path,
      script: props.script,
      custom: props.custom,
    })
    return {
      framework,
      env: vite.env,
      ...(vite.args ? { args: vite.args } : {}),
      ...(vite.warning ? { warning: vite.warning } : {}),
    }
  }
  return {
    framework,
    env: base,
    ...(framework === 'next' || framework === 'webpack'
      ? {
          warning: `Code Inspector is detected as ${framework}, but its preview adapter is not wired yet.`,
        }
      : {}),
  }
}
