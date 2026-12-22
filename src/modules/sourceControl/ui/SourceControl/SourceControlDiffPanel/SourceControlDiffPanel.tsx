import { PatchDiffView } from '../../PatchDiffView/PatchDiffView'
import { Button } from '@agent-center/components/ui/button'
import { apiUrl } from '@agent-center/utils/api/api/api'
import { firstChangedLine } from '@agent-center/modules/sourceControl/lib'
import type { OpenDiff } from '../useWorkingTree/useWorkingTree'

export type SourceControlDiffPanelProps = {
  diff: OpenDiff
  /** Shows Open file, which reveals the first changed line in the Files panel. */
  showOpenFile: boolean
  sourcePath: (path: string) => string
}

const openInFilesPanel = (path: string, line?: number): void => {
  window.dispatchEvent(new CustomEvent('workspace-show-panel', { detail: 'main' }))
  window.dispatchEvent(
    new CustomEvent('workspace-open-file', { detail: line ? { path, line } : path }),
  )
}

/** One file's diff tab in the source control workspace. */
export function SourceControlDiffPanel(props: SourceControlDiffPanelProps) {
  const tab = props.diff
  return (
    <div className='flex min-h-0 flex-1 flex-col gap-2 overflow-hidden p-3'>
      {props.showOpenFile ? (
        <div className='flex shrink-0 justify-end'>
          <Button
            type='button'
            variant='outline'
            size='sm'
            onClick={() => openInFilesPanel(tab.path, firstChangedLine(tab.diff))}
          >
            Open file
          </Button>
        </div>
      ) : null}
      <PatchDiffView
        path={tab.path}
        diff={tab.diff}
        truncated={tab.truncated}
        binary={tab.binary}
        media={tab.media}
        workingAvailable={tab.workingAvailable}
        headAvailable={tab.headAvailable}
        mediaUrl={(side) =>
          apiUrl(
            props.sourcePath(`/media?path=${encodeURIComponent(tab.path)}&side=${side}`),
          )
        }
      />
    </div>
  )
}
