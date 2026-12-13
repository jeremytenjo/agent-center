import type { ReactNode } from 'react'
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '../../../../../components/ui/tabs'
import { StudioSelect } from '../StudioControls'

const studioSections = [
  { id: 'opportunities', label: 'Opportunities' },
  { id: 'drafts', label: 'Drafts' },
  { id: 'publishing', label: 'Publishing' },
  { id: 'sources', label: 'Sources' },
  { id: 'writing', label: 'Writing settings' },
]

export function StudioSectionBar(props: {
  leading?: ReactNode
  projectScope?: string
  projectOptions: { value: string; label: string }[]
  onProjectScope: (scope: string) => void
}) {
  return (
    <header className='flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b bg-card px-4 py-2 @xl:px-6'>
      {props.leading}
      <div className='order-3 min-w-0 flex-1 basis-full overflow-x-auto @4xl:order-none @4xl:basis-auto'>
        <TabsList
          variant='pill'
          className='border-0 bg-transparent'
          aria-label='Content Studio views'
        >
          {studioSections.map(({ id, label }) => (
            <TabsTrigger
              key={id}
              value={id}
              className='h-auto rounded-lg px-3 py-1.5 focus-visible:ring-2 focus-visible:ring-ring data-active:font-semibold data-active:underline underline-offset-4'
            >
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
      {props.projectScope !== undefined && (
        <div className='ms-auto w-48 max-w-full'>
          <StudioSelect
            label='Project scope'
            hideLabel
            value={props.projectScope}
            onChange={props.onProjectScope}
            options={[{ value: 'all', label: 'All projects' }, ...props.projectOptions]}
          />
        </div>
      )}
    </header>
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
