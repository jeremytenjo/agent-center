import type { ReactNode } from 'react'
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '../../../../../components/ui/tabs'
import { PageHeaderTabs } from '../../../../../components/PageHeader/PageHeader'

const studioSections = [
  { id: 'posts', label: 'Posts' },
  { id: 'opportunities', label: 'Opportunities' },
]

export function StudioSectionBar() {
  return <PageHeaderTabs label='Content Studio views' tabs={studioSections} />
}

/** A tab panel with its own row of sub-tabs. */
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
      <Tabs value={props.value} onValueChange={props.onChange} className='h-full min-h-0 gap-0'>
        <div className='shrink-0 overflow-x-auto border-b px-4 py-2 @xl:px-6'>
          <TabsList aria-label={props.label}>
            {props.options.map(([value, label]) => (
              <TabsTrigger key={value} value={value} className='px-3'>
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        {props.children}
      </Tabs>
    </TabsContent>
  )
}
