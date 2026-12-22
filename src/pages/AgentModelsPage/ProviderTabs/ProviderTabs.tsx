import { useEffect, useRef, useState, type ReactNode } from 'react'

import {
  PanelTabList,
  PanelTabTrigger,
} from '@agent-center/components/ui/PanelTab/PanelTab'
import { ProviderLogo } from '@agent-center/modules/providers/ui/ProviderLogo/ProviderLogo'
import { Tabs, TabsContent } from '../../../components/ui/tabs'
import type { ModelGroup } from '../agentModelsForm'

/**
 * Displays one tab per configured AI provider with an animated chip indicator
 * and renders only the selected provider's settings panel.
 */
export function ProviderTabs(props: {
  groups: ModelGroup[]
  renderGroup: (group: ModelGroup) => ReactNode
}) {
  const { groups } = props
  const [selected, setSelected] = useState(() => groups[0]?.label ?? '')
  const previousLabels = useRef<string[]>(groups.map((group) => group.label))

  useEffect(() => {
    const labels = groups.map((group) => group.label)
    const added = labels.find((label) => !previousLabels.current.includes(label))
    previousLabels.current = labels
    if (added) {
      setSelected(added)
      return
    }
    if (labels.length > 0 && !labels.includes(selected)) {
      setSelected(labels[0] ?? '')
    }
  }, [groups, selected])

  if (groups.length === 0) return null

  const active = groups.some((group) => group.label === selected)
    ? selected
    : (groups[0]?.label ?? '')

  return (
    <Tabs value={active} onValueChange={setSelected} className='flex flex-col gap-4'>
      <PanelTabList animated aria-label='AI providers'>
        {groups.map((group) => (
          <PanelTabTrigger
            key={group.label}
            value={group.label}
            className='gap-1.5 px-2.5'
          >
            <ProviderLogo
              provider={group.provider}
              className='size-3.5 text-foreground/85'
            />
            <span>{group.label}</span>
          </PanelTabTrigger>
        ))}
      </PanelTabList>
      {groups.map((group) => (
        <TabsContent key={group.label} value={group.label} className='mt-0'>
          {props.renderGroup(group)}
        </TabsContent>
      ))}
    </Tabs>
  )
}
