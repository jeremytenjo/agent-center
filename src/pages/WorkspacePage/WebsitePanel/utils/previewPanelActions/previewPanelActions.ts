import type { ProcessLogStep } from '../../../../../modules/workspace/ui/ProcessLogsCard/ProcessLogsCard'
import { restartWorkspaceDevServer } from '../../../../../modules/workspace/lib/workspaceServers/workspaceServers'
import { MAIN_WORKSPACE_ID } from '../../../../../modules/workspace/lib/workspaceScope/workspaceScope'
import { requestPreviewTerminalRun } from '../../../../../modules/workspace/lib/previewTerminalRun/previewTerminalRun'
import { resolvePreviewScript } from '../../../utils/previewScript'
import type {
  useManualPreviewState,
  usePreviewConfig,
} from '../../usePreviewConfig/usePreviewConfig'

/** What the preview check is waiting on, shown while it runs. */
export function previewCheckSteps(props: {
  isMain: boolean
  previewCommand: string
  previewSetupError: string | null
  devRunning: boolean
  previewUrl: string
}): ProcessLogStep[] {
  const { isMain, previewCommand, previewSetupError, devRunning, previewUrl } = props
  const steps: ProcessLogStep[] = []
  if (isMain)
    steps.push(
      previewCommand
        ? {
            id: 'config',
            text: `Preview command: ${previewCommand}`,
            state: 'done',
          }
        : previewSetupError
          ? { id: 'config', text: previewSetupError, state: 'failed' }
          : {
              id: 'config',
              text: 'Reading project config…',
              state: 'running',
            },
    )
  steps.push({
    id: 'dev',
    text: devRunning
      ? 'Dev server process is running in the terminal'
      : 'No dev server process running yet',
    state: 'info',
  })
  steps.push({
    id: 'probe',
    text: `Waiting for ${previewUrl} to answer…`,
    state: 'running',
  })
  return steps
}

/** Restarting the preview and running a chosen package.json script in the preview terminal. */
export function previewPanelActions(props: {
  workspaceId: string
  config: ReturnType<typeof usePreviewConfig>
  manual: ReturnType<typeof useManualPreviewState>
  retry: () => void
}) {
  const { workspaceId } = props
  const {
    previewScript,
    setPreviewScript,
    previewCommand,
    setPreviewCommand,
    previewSetupError,
    setPreviewSetupError,
    setPreviewScriptFix,
  } = props.config
  const { manualPreviewPending, setManualPreviewStarting, setPreviewStartError } =
    props.manual
  const restartPreview = (): void => {
    const isWorktree = Boolean(workspaceId && workspaceId !== MAIN_WORKSPACE_ID)
    if (isWorktree) {
      if (workspaceId) void restartWorkspaceDevServer(workspaceId).catch(() => undefined)
      props.retry()
      return
    }
    if (!previewSetupError && previewCommand) {
      runPreviewCommand({ script: previewScript, command: previewCommand })
      return
    }
    manualPreviewPending.current = false
    setManualPreviewStarting(false)
    setPreviewStartError(null)
    props.retry()
  }
  // The preview terminal stops whatever runs there before starting this one.
  const runPreviewCommand = (run: {
    script: string
    command: string
    replaceScript?: string
  }): void => {
    setPreviewStartError(null)
    manualPreviewPending.current = true
    setManualPreviewStarting(true)
    requestPreviewTerminalRun({
      workspaceId: MAIN_WORKSPACE_ID,
      title: run.command,
      ...run,
    })
    props.retry()
  }
  const runSelectedScript = (script: string): void => {
    const { command } = resolvePreviewScript({
      configured: script,
      customCommand: null,
      args: null,
      port: '',
      scripts: [script],
    })
    if (!command) return
    setPreviewScript(script)
    setPreviewCommand(command)
    setPreviewSetupError(null)
    setPreviewScriptFix(null)
    runPreviewCommand({ script, command, replaceScript: previewScript })
  }
  return { restartPreview, runSelectedScript }
}
