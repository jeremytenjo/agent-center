import type { ReactNode } from 'react'
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '../../../../../components/ui/tabs'
import { PageHeaderTabs } from '../../../../../components/PageHeader/PageHeader'
import { StudioSelect } from '../StudioControls'

const studioSections = [
  { id: 'opportunities', label: 'Opportunities' },
  { id: 'drafts', label: 'Drafts' },
  { id: 'publishing', label: 'Publishing' },
  { id: 'sources', label: 'Sources' },
  { id: 'writing', label: 'Writing settings' },
]

export function StudioSectionBar(props: {
  projectScope?: string
  projectOptions: { value: string; label: string }[]
  onProjectScope: (scope: string) => void
}) {
  return (
    <PageHeaderTabs
      label='Content Studio views'
      tabs={studioSections}
      actions={
        props.projectScope !== undefined ? (
          <div className='w-full shrink-0 @xl:w-48'>
            <StudioSelect
              label='Project scope'
              hideLabel
              value={props.projectScope}
              onChange={props.onProjectScope}
              options={[{ value: 'all', label: 'All projects' }, ...props.projectOptions]}
            />
          </div>
        ) : undefined
      }
    />
  )
}

export function StudioSubsection(props: {
  section: 'drafts' | 'sources' | 'writing'
  active: boolean
  value: string
  onChange: (value: string) => void
  children: ReactNode
}) {
  const nav = {
    drafts: {
      label: 'Draft type',
      options: [
        ['posts', 'Posts'],
        ['changelog', 'Changelog'],
      ],
    },
    sources: {
      label: 'Source type',
      options: [
        ['knowledge', 'Development context'],
        ['conversations', 'Conversations'],
      ],
    },
    writing: {
      label: 'Writing settings type',
      options: [
        ['profiles', 'Writing profiles'],
        ['strategies', 'Content strategies'],
      ],
    },
  }[props.section]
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
          <TabsList aria-label={nav.label}>
            {nav.options.map(([value, label]) => (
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
