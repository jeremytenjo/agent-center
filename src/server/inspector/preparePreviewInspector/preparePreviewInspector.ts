import { createEditorHelper } from '../createEditorHelper/createEditorHelper'
import {
  detectPreviewFramework,
  type PreviewFramework,
} from '../detectPreviewFramework/detectPreviewFramework'
import { prepareMetroInspector } from '../prepareMetroInspector/prepareMetroInspector'
import { prepareNextInspector } from '../prepareNextInspector/prepareNextInspector'
import { prepareViteInspector } from '../prepareViteInspector/prepareViteInspector'
import { readKeyboardShortcuts } from '../../../core/repositories/keyboardShortcuts/keyboardShortcuts'
import {
  codeInspectorHotKeys,
  resolveKeyboardShortcuts,
} from '../../../utils/navigation/keyboardShortcuts/keyboardShortcuts'

/**
 * Prepare the environment for the preview process. Only adapters that can be
 * injected from outside the project are wired here; every framework is still
 * detected so unsupported ones can be reported clearly.
 */
export async function preparePreviewInspector(props: {
  root: string
  agentCenterUrl: string
  script?: string | null
  custom?: boolean
  settingsRoot?: string
}): Promise<{
  framework: PreviewFramework
  env: Record<string, string>
  args?: string[]
  warning?: string
  nextWrapperPath?: string
}> {
  const { framework } = detectPreviewFramework({ root: props.root })
  const { path } = createEditorHelper()
  const { shortcuts } = await readKeyboardShortcuts({
    root: props.settingsRoot ?? props.root,
  })
  const bindings = resolveKeyboardShortcuts({ overrides: shortcuts })
  const hotKeys = codeInspectorHotKeys({
    binding: bindings['code-inspector'],
    mac: process.platform === 'darwin',
  })
  const base = {
    AGENT_CENTER_INSPECTOR_URL: props.agentCenterUrl,
    CODE_EDITOR: path,
  }
  if (framework === 'expo') {
    const metro = prepareMetroInspector({
      root: props.root,
      agentCenterUrl: props.agentCenterUrl,
      editorPath: path,
      hotKeys,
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
      hotKeys,
    })
    return {
      framework,
      env: vite.env,
      ...(vite.args ? { args: vite.args } : {}),
      ...(vite.warning ? { warning: vite.warning } : {}),
    }
  }
  if (framework === 'next') {
    const next = prepareNextInspector({
      root: props.root,
      agentCenterUrl: props.agentCenterUrl,
      editorPath: path,
      script: props.script,
      custom: props.custom,
      hotKeys,
    })
    return {
      framework,
      env: next.env,
      ...(next.wrapperPath ? { nextWrapperPath: next.wrapperPath } : {}),
      ...(next.warning ? { warning: next.warning } : {}),
    }
  }
  return {
    framework,
    env: base,
    ...(framework === 'webpack'
      ? {
          warning: `Code Inspector is detected as ${framework}, but its preview adapter is not wired yet.`,
        }
      : {}),
  }
}
