import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@agent-center/components/ui/dropdown-menu'
import {
  panelTabsMenuState,
  togglePanelTab,
  useHiddenPanels,
} from '@agent-center/utils/navigation/useHiddenPanels/useHiddenPanels'

/**
 * The project's panel tab checklist, opened from the title bar's More actions
 * menu. A native menu closes on every click; this one stays open while tabs
 * are toggled. It anchors to an empty trigger under the More actions button.
 */
export function PanelTabsMenu(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  // Subscribe, so a toggle re-renders the checklist.
  useHiddenPanels()
  const tabs = panelTabsMenuState()
  return (
    <DropdownMenu open={props.open} onOpenChange={props.onOpenChange}>
      <DropdownMenuTrigger asChild>
        <span
          aria-hidden
          className='pointer-events-none absolute right-0 bottom-0 size-0'
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent align='end' className='[app-region:no-drag]'>
        <DropdownMenuLabel>Panel Tabs</DropdownMenuLabel>
        {tabs.map((tab) => (
          <DropdownMenuCheckboxItem
            key={tab.id}
            checked={tab.shown}
            disabled={tab.locked}
            onSelect={(event) => event.preventDefault()}
            onCheckedChange={() => togglePanelTab(tab.id)}
          >
            {tab.label}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
