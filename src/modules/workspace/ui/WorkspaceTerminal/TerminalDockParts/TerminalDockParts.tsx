import {
  createContext,
  lazy,
  Suspense,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react'
import type { IDockviewPanelHeaderProps, IDockviewPanelProps } from 'dockview-react'
import { PlusIcon, TerminalIcon } from 'lucide-react'
import { Button } from '../../../../../components/ui/button'
import { PanelTab } from '../../../../../components/ui/PanelTab/DockPanelTab/DockPanelTab'
import { useDockPanelVisibility } from '../../DockableWorkspace/DockableWorkspacePanelContent/DockableWorkspacePanelContent'
import { Skeleton } from '../../../../../components/ui/skeleton'
import type { TerminalParams } from '../utils/runTerminalScript/runTerminalScript'

const WorkspaceTerminal = lazy(() =>
  import('../WorkspaceTerminal').then((module) => ({
    default: module.WorkspaceTerminal,
  })),
)

export const AddTerminalContext = createContext<() => void>(() => {})

const TERMINAL_SKELETON_LINE_WIDTHS = [
  'w-48',
  'w-72 max-w-full',
  'w-56 max-w-full',
  'w-80 max-w-full',
  'w-40',
  'w-64 max-w-full',
]

export function TerminalPanel(props: IDockviewPanelProps<TerminalParams>) {
  const defaultTitle = useRef(props.params.defaultTitle ?? props.api.title ?? 'Terminal')
  const visible = useDockPanelVisibility()
  const [opened, setOpened] = useState(visible)
  useEffect(() => {
    if (visible) setOpened(true)
  }, [visible])
  if (!opened && !visible && !props.params.command && !props.params.script) return null
  return (
    <Suspense
      fallback={
        <div
          role='status'
          aria-label='Loading terminal'
          className='absolute inset-0 flex flex-col gap-2 bg-background p-3'
        >
          {TERMINAL_SKELETON_LINE_WIDTHS.map((widthClass, index) => (
            <Skeleton key={index} className={`h-3.5 ${widthClass}`} />
          ))}
        </div>
      }
    >
      <WorkspaceTerminal
        sessionKey={props.api.id}
        command={props.params.command}
        script={props.params.script}
        preview={props.params.preview}
        previewStart={props.params.previewStart}
        onProcessChange={(title) => props.api.setTitle(title ?? defaultTitle.current)}
      />
    </Suspense>
  )
}

export function TerminalTab(props: IDockviewPanelHeaderProps) {
  return (
    <PanelTab
      tab={props}
      icon={
        <TerminalIcon
          aria-hidden='true'
          className='size-3.5 shrink-0 text-muted-foreground'
        />
      }
      onClose={() => {
        window.dispatchEvent(
          new CustomEvent('workspace-terminal-close', { detail: props.api.id }),
        )
        props.api.close()
      }}
    />
  )
}

export function AddTerminalAction() {
  const add = useContext(AddTerminalContext)
  return (
    <Button
      variant='ghost'
      size='icon-sm'
      className='mr-1.5'
      aria-label='New terminal'
      title='New terminal'
      onClick={add}
    >
      <PlusIcon />
    </Button>
  )
}
