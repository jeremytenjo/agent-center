import type { ReactNode } from 'react'
import { TabsContent } from '../../../../../components/ui/tabs'
import {
  SubTabs,
  SubTabsList,
  SubTabsTrigger,
} from '../../../../../components/ui/sub-tabs'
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
      <SubTabs
        value={props.value}
        onValueChange={props.onChange}
        className='h-full min-h-0 gap-0'
      >
        <div className='shrink-0 overflow-x-auto border-b px-4 py-2 @xl:px-6'>
          <SubTabsList aria-label={props.label}>
            {props.options.map(([value, label]) => (
              <SubTabsTrigger key={value} value={value} className='px-3'>
                {label}
              </SubTabsTrigger>
            ))}
          </SubTabsList>
        </div>
        {props.children}
      </SubTabs>
    </TabsContent>
  )
}
