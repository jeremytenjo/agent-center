import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  CheckIcon,
  ChevronDownIcon,
  EllipsisIcon,
  FolderIcon,
  MessageCircleMoreIcon,
  PlusIcon,
} from 'lucide-react'
import { PinStateIcon } from '../../../../components/ui/PinStateIcon'
import { withAgentCenterParams } from '../../../../utils/navigation/agentFeatureUrl/agentFeatureUrl'
import { cn } from 'cn'
import { type WorkspaceSummary } from '../../../../modules/workspace/lib/workspaceServers/workspaceServers'
import { Button } from '../../../../components/ui/button'
import { NEW_FEATURE_EVENT } from '../../../../utils/features/newFeatureEvent/newFeatureEvent'
import { PanelTabsMenu } from '../PanelTabsMenu/PanelTabsMenu'
import { PhoneProjectQrDialog } from '../../../../modules/phoneAccess/ui/PhoneProjectQrDialog/PhoneProjectQrDialog'
import type { TitleBarMenuState } from '../../../../utils/host/titleBarMenuActions/titleBarMenuActions'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from '../../../../components/ui/dropdown-menu'
import { desktopBridge } from '../../../../utils/host/host/host'

/** A registered project as the host lists it. */
type DesktopProjectSummary = {
  name: string
  path: string
  available: boolean
  favicon?: string
}

export function BreadcrumbMenu(props: {
  label: string
  leading?: ReactNode
  href?: string
  current?: boolean
  onOpen?: () => void
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const openedByHover = useRef(false)
  const lastPointerType = useRef<string | undefined>(undefined)
  const cancelClose = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current)
    closeTimer.current = undefined
  }
  const scheduleClose = () => {
    cancelClose()
    closeTimer.current = setTimeout(() => setOpen(false), 180)
  }
  useEffect(() => () => cancelClose(), [])
  useEffect(() => {
    if (open) props.onOpen?.()
  }, [open, props.onOpen])
  const navigate = () => {
    if (!props.href) return
    setOpen(false)
    window.location.assign(props.href)
  }
  return (
    <DropdownMenu open={open} onOpenChange={setOpen} modal={false}>
      <DropdownMenuTrigger asChild>
        <a
          href={props.href}
          role={props.href ? undefined : 'button'}
          tabIndex={0}
          aria-current={props.current ? 'page' : undefined}
          className={cn(
            'inline-flex max-w-full items-center rounded-sm hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none data-[state=open]:text-foreground',
            props.current && 'text-foreground',
          )}
          onPointerEnter={(event) => {
            if (event.pointerType !== 'mouse') return
            cancelClose()
            openedByHover.current = true
            setOpen(true)
          }}
          onPointerLeave={(event) => {
            if (event.pointerType === 'mouse') scheduleClose()
          }}
          onPointerDown={(event) => {
            lastPointerType.current = event.pointerType
            // A mouse click navigates; the menu opens on hover. Touch has no
            // hover, so its tap still opens the menu.
            if (event.pointerType === 'mouse') event.preventDefault()
          }}
          onClick={() => {
            // Touch taps already opened the menu; a mouse click navigates.
            if (lastPointerType.current === 'touch') return
            if (props.href) navigate()
            else if (lastPointerType.current === 'mouse') setOpen(false)
          }}
          onKeyDown={(event) => {
            if (!props.href) return
            if (event.key !== 'Enter' && event.key !== ' ') return
            event.preventDefault()
            navigate()
          }}
        >
          <span className='inline-flex min-w-0 items-center gap-1.5 leading-4'>
            {props.leading}
            <span className='truncate'>{props.label}</span>
          </span>
        </a>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align='start'
        className='max-h-80 max-w-[calc(100vw-1rem)] overflow-y-auto [app-region:no-drag]'
        onPointerEnter={cancelClose}
        onPointerLeave={scheduleClose}
        onCloseAutoFocus={(event) => {
          if (openedByHover.current) event.preventDefault()
        }}
      >
        {props.children}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function ProjectOptions(props: {
  otherProjects: DesktopProjectSummary[]
  loaded: boolean
  failed: boolean
  onError: (message: string) => void
}) {
  const { otherProjects } = props
  return (
    <>
      {' '}
      {otherProjects.map((project) => (
        <DropdownMenuItem
          key={project.path}
          disabled={!project.available}
          onSelect={() => {
            props.onError('')
            void desktopBridge()
              ?.openProject(project.path)
              .catch((error: unknown) => {
                props.onError(error instanceof Error ? error.message : String(error))
              })
          }}
        >
          {project.favicon ? (
            <img
              src={project.favicon}
              alt=''
              aria-hidden='true'
              className='size-4 shrink-0 rounded-sm object-contain'
            />
          ) : null}
          <span className='truncate'>{project.name}</span>
          {!project.available ? (
            <span className='ml-auto text-xs text-muted-foreground'>Unavailable</span>
          ) : null}
        </DropdownMenuItem>
      ))}
      {props.failed ? (
        <DropdownMenuItem disabled>Could not load projects</DropdownMenuItem>
      ) : !props.loaded ? (
        <DropdownMenuItem disabled>Loading projects…</DropdownMenuItem>
      ) : otherProjects.length === 0 ? (
        <DropdownMenuItem disabled>No other projects</DropdownMenuItem>
      ) : null}
    </>
  )
}

export function WorkspaceOptions(props: {
  workspaces?: WorkspaceSummary[]
  failed: boolean
  activeId?: string
  onChoose: (workspace: WorkspaceSummary) => void
}) {
  return (
    <>
      {' '}
      {props.failed ? (
        <DropdownMenuItem disabled>Could not load workspaces</DropdownMenuItem>
      ) : !props.workspaces ? (
        <DropdownMenuItem disabled>Loading workspaces…</DropdownMenuItem>
      ) : (
        props.workspaces.map((workspace) => {
          const active = workspace.id === props.activeId
          return (
            <DropdownMenuItem
              key={workspace.id}
              onSelect={() => props.onChoose(workspace)}
              className='gap-3'
            >
              <CheckIcon
                aria-hidden='true'
                className={cn('size-3.5 shrink-0', active ? 'opacity-100' : 'opacity-0')}
              />
              <span className='min-w-0 truncate'>{workspace.name}</span>
            </DropdownMenuItem>
          )
        })
      )}
    </>
  )
}

/** The narrow-window breadcrumb: one menu with the project, its workspaces and other projects. */
export function CompactProjectMenu(props: {
  agentCenterHref?: string
  projectName?: string
  workspaceName: string
  projectFavicon?: string
  workspaceOptions: ReactNode
  projectOptions: ReactNode
}) {
  const { projectName, workspaceName, projectFavicon } = props
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          variant='titlebar'
          size='xs'
          className='max-w-full gap-1 px-0 text-foreground'
          title={
            projectName ? projectName + ' · ' + workspaceName : 'Projects and workspaces'
          }
          aria-label='Projects and workspaces'
        >
          {projectFavicon ? (
            <img
              src={projectFavicon}
              alt=''
              className='size-4 shrink-0 rounded-sm object-contain'
            />
          ) : (
            <FolderIcon className='size-4 min-[360px]:hidden' />
          )}
          <span className='hidden truncate min-[360px]:block'>
            {projectName ?? 'Agent Center'}
          </span>
          <ChevronDownIcon className='size-3' />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align='start'
        className='max-h-[min(26rem,80vh)] w-[min(16rem,calc(100vw-1rem))] overflow-y-auto [app-region:no-drag]'
      >
        <DropdownMenuItem asChild>
          <a href={props.agentCenterHref}>Agent Center</a>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <a href={withAgentCenterParams('#/')}>
            <span className='truncate'>{projectName ?? 'Project home'}</span>
          </a>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <p className='px-2 py-1 text-xs text-muted-foreground'>Workspaces</p>
        {props.workspaceOptions}
        <DropdownMenuSeparator />
        <p className='px-2 py-1 text-xs text-muted-foreground'>Other projects</p>
        {props.projectOptions}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function TitleBarToggle(props: {
  label: string
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Button
      type='button'
      variant='titlebar'
      size='icon-xs'
      className='[app-region:no-drag]'
      aria-label={props.label}
      aria-pressed
      title={props.label}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      {props.children}
    </Button>
  )
}

export function ExitComposerViewButton(props: { onClick: () => void }) {
  return (
    <TitleBarToggle label='Exit Composer View' onClick={props.onClick}>
      <MessageCircleMoreIcon className='size-3.5' />
    </TitleBarToggle>
  )
}

export function UnpinButton(props: { disabled: boolean; onClick: () => void }) {
  return (
    <TitleBarToggle
      label='Unpin from Top'
      disabled={props.disabled}
      onClick={props.onClick}
    >
      <PinStateIcon pinned />
    </TitleBarToggle>
  )
}

export function ProjectCrumb(props: {
  projectName: string
  favicon?: string
  home: boolean
  children: ReactNode
}) {
  const projectFavicon = props.favicon
  return (
    <BreadcrumbMenu
      label={props.projectName}
      href={!props.home ? withAgentCenterParams('#/') : undefined}
      current={props.home}
      leading={
        projectFavicon ? (
          <img
            src={projectFavicon}
            alt=''
            aria-hidden='true'
            className='size-4 shrink-0 rounded-sm object-contain'
          />
        ) : undefined
      }
    >
      {props.children}
    </BreadcrumbMenu>
  )
}

export function NewFeatureButton() {
  return (
    <Button
      type='button'
      variant='titlebar'
      size='xs'
      className='[app-region:no-drag] max-lg:size-6 max-lg:px-0!'
      title='New feature (⇧⌘N)'
      onClick={() => window.dispatchEvent(new Event(NEW_FEATURE_EVENT))}
    >
      <PlusIcon data-icon='inline-start' />
      <span className='max-lg:sr-only'>New feature</span>
    </Button>
  )
}

export function MoreActionsButton(props: { state: TitleBarMenuState }) {
  return (
    <Button
      type='button'
      variant='titlebar'
      size='icon-xs'
      className='[app-region:no-drag]'
      aria-label='More actions'
      title='More actions'
      onClick={() => desktopBridge()?.showTitleBarMenu?.(props.state)}
    >
      <EllipsisIcon className='size-4' />
    </Button>
  )
}

export function ProjectDialogs(props: {
  panelTabsOpen: boolean
  setPanelTabsOpen: (open: boolean) => void
  phoneQrOpen: boolean
  setPhoneQrOpen: (open: boolean) => void
  projectName?: string
  projectPath?: string
}) {
  return (
    <>
      <PanelTabsMenu open={props.panelTabsOpen} onOpenChange={props.setPanelTabsOpen} />
      <PhoneProjectQrDialog
        open={props.phoneQrOpen}
        onOpenChange={props.setPhoneQrOpen}
        projectName={props.projectName}
        projectPath={props.projectPath}
        onOpenSettings={() => {
          window.location.hash = withAgentCenterParams('#/settings/phone-access')
        }}
      />
    </>
  )
}
