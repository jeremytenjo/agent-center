import { PanelTabList, PanelTabTrigger } from '../../../components/PanelTab/PanelTab'
import { Tabs, TabsContent } from '../../../components/ui/tabs'
import type { DebugSection } from '../../../hooks/useHashRoute'
import { withAgentCenterParams } from '../../../lib/agentFeatureUrl'
import { TerminalProcessesSettings } from './TerminalProcessesSettings/TerminalProcessesSettings'

const DEBUG_SECTIONS: { id: DebugSection; label: string }[] = [
  { id: 'terminal-processes', label: 'Terminal Processes' },
]

/** Debugging tools that belong to the machine and project, not to one feature. */
export function DebugSettings(props: {
  section: DebugSection
  onSectionChange?: (section: DebugSection) => void
}) {
  return (
    <Tabs
      value={props.section}
      onValueChange={(value) => {
        if (!DEBUG_SECTIONS.some((section) => section.id === value)) return
        if (props.onSectionChange) {
          props.onSectionChange(value as DebugSection)
          return
        }
        window.location.hash = withAgentCenterParams(
          `#/settings/debug/${value as DebugSection}`,
        )
      }}
      className='gap-4'
    >
      <PanelTabList animated aria-label='Debug settings'>
        {DEBUG_SECTIONS.map((section) => (
          <PanelTabTrigger key={section.id} value={section.id} className='px-2.5'>
            {section.label}
          </PanelTabTrigger>
        ))}
      </PanelTabList>
      <TabsContent value='terminal-processes' className='flex flex-col gap-4'>
        <TerminalProcessesSettings />
      </TabsContent>
    </Tabs>
  )
}
