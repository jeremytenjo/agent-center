import { PlayIcon } from 'lucide-react'
import {
  PreviewScriptPicker,
  type PreviewScriptOption,
} from '../../../../modules/workspace/ui/PreviewScriptPicker/PreviewScriptPicker'
import { ProcessLogsCard } from '../../../../modules/workspace/ui/ProcessLogsCard/ProcessLogsCard'
import { Button } from '../../../../components/ui/button'
import { withAgentCenterParams } from '../../../../utils/navigation/agentFeatureUrl/agentFeatureUrl'
import type { ReactNode } from 'react'

/** Why the project preview is not serving, with the fix that applies: pick a script, open settings, run or retry. */
export function PreviewUnavailable(props: {
  isWorktree: boolean
  url: string
  devMessage?: string
  previewCommand: string
  previewSetupError: string | null
  previewStartError: string | null
  previewScriptFix: { scripts: PreviewScriptOption[]; current: string | null } | null
  devRunning: boolean
  runButton: ReactNode
  onRunScript: (script: string) => void
  onRestart: () => void
}) {
  return (
    <>
      <p>
        {!props.isWorktree &&
        props.previewCommand &&
        !props.previewSetupError &&
        !props.previewStartError &&
        !props.devRunning
          ? 'Dev server not running'
          : `Project preview is unavailable at ${props.url}.`}
      </p>
      <ProcessLogsCard
        label='Development server status'
        steps={[
          ...(props.devMessage
            ? [
                {
                  id: 'dev-message',
                  text: props.devMessage,
                  state: 'failed' as const,
                },
              ]
            : []),
          ...(!props.isWorktree && props.previewSetupError
            ? [
                {
                  id: 'setup-error',
                  text: props.previewSetupError,
                  state: 'failed' as const,
                },
              ]
            : []),
          ...(!props.isWorktree && props.previewStartError
            ? [
                {
                  id: 'start-error',
                  text: props.previewCommand
                    ? `${props.previewCommand} failed`
                    : 'Dev server failed to start',
                  state: 'failed' as const,
                },
              ]
            : []),
        ]}
        output={
          !props.isWorktree && props.previewStartError
            ? props.previewStartError.split('\n').filter((line) => line.length > 0)
            : []
        }
        hint={
          props.isWorktree
            ? 'The dev server for this worktree is not serving yet.'
            : props.previewSetupError && props.previewScriptFix
              ? 'Choose the package.json script that starts the dev server.'
              : props.previewSetupError
                ? 'Update the preview script in Project settings, then retry.'
                : props.previewCommand
                  ? `Run ${props.previewCommand} to open the preview.`
                  : 'Run the project’s development server to open the preview.'
        }
        actions={
          <>
            {!props.isWorktree && props.previewSetupError && props.previewScriptFix ? (
              <PreviewScriptPicker
                scripts={props.previewScriptFix.scripts}
                current={props.previewScriptFix.current}
                onSaved={props.onRunScript}
              />
            ) : null}
            {!props.isWorktree && props.previewSetupError ? (
              <Button
                size='sm'
                variant={props.previewScriptFix ? 'outline' : 'default'}
                onClick={() => {
                  window.location.hash = withAgentCenterParams(
                    '#/agent-center/settings/config',
                  )
                  window.dispatchEvent(
                    new CustomEvent('workspace-show-panel', { detail: 'settings' }),
                  )
                }}
              >
                Open project settings
              </Button>
            ) : null}
            {props.isWorktree ? (
              <Button size='sm' onClick={props.onRestart}>
                <PlayIcon />
                Restart dev server
              </Button>
            ) : null}
            {!props.isWorktree && !props.previewSetupError && props.previewCommand ? (
              props.runButton
            ) : props.previewSetupError && props.previewScriptFix ? null : (
              <Button variant='outline' size='sm' onClick={props.onRestart}>
                Retry
              </Button>
            )}
          </>
        }
      />
    </>
  )
}
