import { useEffect, useRef, useState } from 'react'
import { type IDockviewPanelProps } from 'dockview-react'
import { type PreviewScriptOption } from '../../../../modules/workspace/ui/PreviewScriptPicker/PreviewScriptPicker'
import { apiGet } from '../../../../utils/api/api/api'
import { MAIN_WORKSPACE_ID } from '../../../../modules/workspace/lib/workspaceScope/workspaceScope'
import { resolvePreviewScript, type PreviewStatus } from '../../utils/previewScript'
import { previewIdFor } from '../../workspaceDockContext'
import { desktopBridge } from '../../../../utils/host/host/host'
import type { WebsiteParams } from '../WebsitePanel'

/** The main preview's configured command, or why it cannot start, read from the project config. */
export function usePreviewConfig(props: {
  project?: boolean
  url: string
  workspaceId: string
  activeWorkspaceId: string
  attempt: number
}) {
  const { workspaceId, activeWorkspaceId, attempt } = props
  const [previewScript, setPreviewScript] = useState('')
  const [previewCommand, setPreviewCommand] = useState('')
  const [previewSetupError, setPreviewSetupError] = useState<string | null>(null)
  const [previewConfigured, setPreviewConfigured] = useState<boolean | null>(null)
  const [projectScripts, setProjectScripts] = useState<PreviewScriptOption[]>([])
  // Set when picking a package.json script fixes the setup error in place.
  const [previewScriptFix, setPreviewScriptFix] = useState<{
    scripts: PreviewScriptOption[]
    current: string | null
  } | null>(null)
  useEffect(() => {
    if (
      !props.project ||
      workspaceId !== MAIN_WORKSPACE_ID ||
      activeWorkspaceId !== workspaceId
    )
      return
    let cancelled = false
    void Promise.all([
      apiGet<{
        config: {
          preview: {
            script: string | null
            npmScript: string | null
            command: string | null
            args: string[] | null
          }
        }
        diagnostics: { message?: string }[]
      }>({ path: '/api/project/config?workspace=main' }),
      apiGet<{ hasPackageJson?: boolean; scripts: PreviewScriptOption[] }>({
        path: '/api/project/npm-scripts?workspace=main',
      }),
    ])
      .then(([config, scripts]) => {
        if (cancelled) return
        setPreviewScriptFix(null)
        setProjectScripts(scripts.scripts)
        if (config.diagnostics.length > 0) {
          setPreviewConfigured(true)
          setPreviewSetupError(
            config.diagnostics[0]?.message ??
              'Fix agent-center.config.ts in Project settings before starting the preview.',
          )
          setPreviewScript('')
          setPreviewCommand('')
          return
        }
        const preview = config.config?.preview
        const configured = preview?.npmScript ?? preview?.script ?? null
        setPreviewConfigured(
          Boolean(configured || preview?.command || scripts.scripts.length),
        )
        const resolved = resolvePreviewScript({
          configured,
          customCommand: preview?.command ?? null,
          args: preview?.args ?? null,
          port: new URL(props.url).port,
          scripts: scripts.scripts.map((item) => item.name),
          hasPackageJson: scripts.hasPackageJson ?? true,
        })
        if (resolved.error) {
          setPreviewSetupError(resolved.error)
          if (resolved.fix === 'npm-script' && scripts.scripts.length > 0)
            setPreviewScriptFix({ scripts: scripts.scripts, current: configured })
          setPreviewScript('')
          setPreviewCommand('')
          return
        }
        setPreviewSetupError(null)
        setPreviewScript(resolved.script ?? '')
        setPreviewCommand(resolved.command ?? '')
      })
      .catch(() => {
        if (!cancelled) {
          setPreviewConfigured(true)
          setPreviewScriptFix(null)
          setPreviewSetupError('Could not load project configuration.')
          setPreviewScript('')
          setPreviewCommand('')
        }
      })
    return () => {
      cancelled = true
    }
  }, [props.project, props.url, workspaceId, activeWorkspaceId, attempt])
  return {
    previewScript,
    setPreviewScript,
    previewCommand,
    setPreviewCommand,
    previewSetupError,
    setPreviewSetupError,
    previewConfigured,
    projectScripts,
    previewScriptFix,
    setPreviewScriptFix,
  }
}

/** Tracks the panel's visibility and follows navigation inside a non-project preview. */
export function usePreviewPanelSync(props: {
  api: IDockviewPanelProps<WebsiteParams>['api']
  project?: boolean
  workspaceId: string
}) {
  const { workspaceId } = props
  const [visible, setVisible] = useState(props.api.isVisible)
  useEffect(() => {
    const subscription = props.api.onDidVisibilityChange((event) =>
      setVisible(event.isVisible),
    )
    return () => subscription.dispose()
  }, [props.api])
  useEffect(() => {
    const bridge = desktopBridge()
    if (!bridge?.onPreviewState || props.project) return
    const previewId = previewIdFor({ workspaceId, panelId: props.api.id })
    return bridge.onPreviewState((next) => {
      if (next.id !== previewId) return
      const params = (props.api.getParameters() ?? {}) as WebsiteParams
      if (params.url === next.url) return
      props.api.updateParameters({ ...params, url: next.url })
    })
  }, [props.api, props.project, workspaceId])
  return { visible }
}

/** A dev command started from the panel, until the preview answers, fails or times out. */
export function useManualPreviewState() {
  const [manualPreviewStarting, setManualPreviewStarting] = useState(false)
  const manualPreviewPending = useRef(false)
  const [previewStartError, setPreviewStartError] = useState<string | null>(null)
  return {
    manualPreviewStarting,
    setManualPreviewStarting,
    manualPreviewPending,
    previewStartError,
    setPreviewStartError,
  }
}

export function useManualPreviewEffects(props: {
  manual: ReturnType<typeof useManualPreviewState>
  status: PreviewStatus
  workspaceKey: string
}) {
  const { status, workspaceKey } = props
  const {
    manualPreviewStarting,
    setManualPreviewStarting,
    manualPreviewPending,
    setPreviewStartError,
  } = props.manual
  useEffect(() => {
    if (status !== 'running') return
    manualPreviewPending.current = false
    setManualPreviewStarting(false)
    setPreviewStartError(null)
  }, [status])
  useEffect(() => {
    // Restored terminals can report errors even when no dev command was requested.
    const onResult = (event: Event) => {
      if (!manualPreviewPending.current) return
      const detail = (
        event as CustomEvent<{
          workspaceId?: string
          success?: boolean
          message?: string
        }>
      ).detail
      if (detail?.workspaceId !== workspaceKey || detail.success === true) return
      manualPreviewPending.current = false
      setManualPreviewStarting(false)
      setPreviewStartError(
        typeof detail.message === 'string' && detail.message
          ? detail.message
          : 'The dev command failed.',
      )
    }
    window.addEventListener('workspace-preview-dev-result', onResult)
    return () => window.removeEventListener('workspace-preview-dev-result', onResult)
  }, [workspaceKey])
  useEffect(() => {
    if (!manualPreviewStarting || status === 'running') return
    const timer = window.setTimeout(() => {
      manualPreviewPending.current = false
      setManualPreviewStarting(false)
      setPreviewStartError(
        'Timed out waiting for the development server. Open the terminal tab to inspect the output.',
      )
    }, 120_000)
    return () => window.clearTimeout(timer)
  }, [manualPreviewStarting, status])
}
