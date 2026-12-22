import { readKeyboardShortcuts } from '../../../core/repositories/keyboardShortcuts/keyboardShortcuts'
import {
  codeInspectorHotKeys,
  resolveKeyboardShortcuts,
} from '../../../utils/navigation/keyboardShortcuts/keyboardShortcuts'
import { createEditorHelper } from '../createEditorHelper/createEditorHelper'
import { detectPreviewFramework } from '../detectPreviewFramework/detectPreviewFramework'
import { prepareMetroInspector } from '../prepareMetroInspector/prepareMetroInspector'

const REGISTER_URL = new URL('./register.mjs', import.meta.url).href

/** Append the preload to NODE_OPTIONS once, keeping the project's own options. */
export function withInspectorPreload(props: { nodeOptions?: string }): {
  nodeOptions: string
} {
  const flag = `--import=${REGISTER_URL}`
  const current = props.nodeOptions?.trim() ?? ''
  if (current.includes(REGISTER_URL)) return { nodeOptions: current }
  return { nodeOptions: current ? `${current} ${flag}` : flag }
}

/**
 * Environment that adds Code Inspector to the main preview without changing
 * the project. Vite and Next.js get it from a Node preload, so it also reaches
 * dev servers a project's own dev script starts; Expo gets a Metro config
 * override. The inspector stays off when its shortcut is turned off.
 */
export async function prepareMainPreviewInspector(props: {
  root: string
  agentCenterUrl: string
  nodeOptions?: string
}): Promise<{ env: Record<string, string>; warning?: string }> {
  const { shortcuts } = await readKeyboardShortcuts({ root: props.root })
  const hotKeys = codeInspectorHotKeys({
    binding: resolveKeyboardShortcuts({ overrides: shortcuts })['code-inspector'],
    mac: process.platform === 'darwin',
  })
  if (!hotKeys) return { env: {} }
  const env: Record<string, string> = {
    AGENT_CENTER_INSPECTOR_PRELOAD: JSON.stringify({ hotKeys }),
    NODE_OPTIONS: withInspectorPreload({ nodeOptions: props.nodeOptions }).nodeOptions,
  }
  if (detectPreviewFramework({ root: props.root }).framework !== 'expo') return { env }
  const metro = prepareMetroInspector({
    root: props.root,
    agentCenterUrl: props.agentCenterUrl,
    editorPath: createEditorHelper().path,
    hotKeys,
  })
  return {
    env: { ...env, ...metro.env },
    ...(metro.warning ? { warning: metro.warning } : {}),
  }
}
