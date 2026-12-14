import {
  SubTabs,
  SubTabsContent,
  SubTabsList,
  SubTabsTrigger,
} from '../../../components/ui/sub-tabs'
import type { DebugSection } from '../../../hooks/useHashRoute'
import { withAgentCenterParams } from '../../../lib/agentFeatureUrl'
import { TerminalProcessesSettings } from './TerminalProcessesSettings/TerminalProcessesSettings'

const DEBUG_SECTIONS: { id: DebugSection; label: string }[] = [
  { id: 'terminal-processes', label: 'Terminal Processes' },
]

/** Debugging tools that belong to the machine and project, not to one feature. */
export function DebugSettings(props: { section: DebugSection }) {
  return (
    <SubTabs
      value={props.section}
      onValueChange={(value) => {
        if (!DEBUG_SECTIONS.some((section) => section.id === value)) return
        window.location.hash = withAgentCenterParams(
          `#/settings/debug/${value as DebugSection}`,
        )
      }}
      className='gap-4'
    >
      <SubTabsList className='h-auto w-full justify-start sm:w-fit'>
        {DEBUG_SECTIONS.map((section) => (
          <SubTabsTrigger key={section.id} value={section.id} className='px-3'>
            {section.label}
          </SubTabsTrigger>
        ))}
      </SubTabsList>
      <SubTabsContent value='terminal-processes' className='flex flex-col gap-4'>
        <TerminalProcessesSettings />
      </SubTabsContent>
    </SubTabs>
  )
}
