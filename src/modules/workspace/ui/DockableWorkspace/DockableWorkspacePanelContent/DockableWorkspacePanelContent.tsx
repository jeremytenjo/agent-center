import {
  createContext,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react'
import type { IDockviewPanelHeaderProps, IDockviewPanelProps } from 'dockview-react'
import { TabAccessibleNameContext } from '../../../../../utils/lib/tabAccessibleName/tabAccessibleName'
import { cn } from 'cn'
import { Skeleton } from '../../../../../components/ui/skeleton'
import type { DockableWorkspacePanel } from '../DockableWorkspace'

const PanelVisibility = createContext(true)
export function useDockPanelVisibility() {
  return useContext(PanelVisibility)
}
export const PanelContext = createContext<Record<string, DockableWorkspacePanel>>({})
export function DockableWorkspacePanelContent(props: IDockviewPanelProps) {
  const panels = useContext(PanelContext)
  const [visible, setVisible] = useState(props.api.isVisible)
  const [shown, setShown] = useState(props.api.isVisible)
  const panel = panels[props.api.id]
  useEffect(() => {
    const updateVisibility = (isVisible: boolean) => {
      setVisible(isVisible)
      if (isVisible) setShown(true)
    }
    updateVisibility(props.api.isVisible)
    const subscription = props.api.onDidVisibilityChange((event) =>
      updateVisibility(event.isVisible),
    )
    return () => subscription.dispose()
  }, [props.api])
  return (
    <div
      data-id='DockableWorkspacePanelContent'
      hidden={!visible}
      className={cn(
        '@container h-full min-h-0 min-w-0',
        panels[props.api.id]?.scrollable === false ? 'overflow-hidden' : 'overflow-auto',
      )}
    >
      <PanelVisibility.Provider value={visible}>
        {(!panel?.mountOnFirstShow || visible || shown) && (
          <Suspense
            fallback={
              <div
                role='status'
                aria-label='Loading panel'
                className='flex h-full flex-col gap-3 p-4'
              >
                <div className='flex shrink-0 items-center justify-between gap-2'>
                  <Skeleton className='h-7 w-40 rounded-md' />
                  <Skeleton className='h-7 w-24 rounded-md' />
                </div>
                <div className='flex min-h-0 flex-1 flex-col gap-2.5'>
                  <Skeleton className='h-4 w-3/4' />
                  <Skeleton className='h-4 w-1/2' />
                  <Skeleton className='min-h-0 w-full flex-1 rounded-xl' />
                </div>
              </div>
            }
          >
            {panel?.content}
          </Suspense>
        )}
      </PanelVisibility.Provider>
    </div>
  )
}
export function DockableWorkspaceTab(props: IDockviewPanelHeaderProps) {
  const panels = useContext(PanelContext)
  const panel = panels[props.api.id]
  const label =
    panel?.label ?? (typeof panel?.title === 'string' ? panel.title : props.api.id)
  const { api } = props
  const setName = useCallback(
    (name: string | null) => {
      const next = name ?? label
      if (api.title !== next) api.setTitle(next)
    },
    [api, label],
  )
  return (
    <div className='dv-default-tab' title={label}>
      <TabAccessibleNameContext.Provider value={setName}>
        <span className='dv-default-tab-content'>{panel?.title ?? props.api.id}</span>
      </TabAccessibleNameContext.Provider>
    </div>
  )
}
