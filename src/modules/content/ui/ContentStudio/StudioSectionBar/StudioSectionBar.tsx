import type { ReactNode } from 'react'
import { Tabs, TabsContent } from '../../../../../components/ui/tabs'
import {
  PanelTabList,
  PanelTabTrigger,
} from '../../../../../components/ui/PanelTab/PanelTab'

/** A tab panel with its own row of panel tabs. */
export function StudioSubsection(props: {
  section: string
  label: string
  options: [value: string, label: string][]
  active: boolean
  value: string
  onChange: (value: string) => void
  children: ReactNode
}) {
  return (
    <TabsContent
      value={props.section}
      forceMount
      hidden={!props.active}
      className='min-h-0 data-[state=inactive]:hidden'
    >
      <Tabs
        value={props.value}
        onValueChange={props.onChange}
        className='h-full min-h-0 gap-0'
      >
        <div className='shrink-0 overflow-x-auto border-b px-4 py-2 @xl:px-6'>
          <PanelTabList animated aria-label={props.label}>
            {props.options.map(([value, label]) => (
              <PanelTabTrigger key={value} value={value} className='px-2.5'>
                {label}
              </PanelTabTrigger>
            ))}
          </PanelTabList>
        </div>
        {props.children}
      </Tabs>
    </TabsContent>
  )
}
