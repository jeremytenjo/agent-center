import type { JobExample } from '../../../../schemas/job.schema'
import { Badge } from '../../../../components/ui/badge'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../../components/ui/tabs'
import { JobMarkdown } from '../JobMarkdown/JobMarkdown'

function ExampleCard(props: { example: JobExample }) {
  const { example } = props
  return (
    <div className='flex flex-col gap-3 rounded-xl bg-muted/40 p-4 ring-1 ring-foreground/10'>
      {example.title ? <p className='text-sm font-medium'>{example.title}</p> : null}
      {example.you ? (
        <div className='self-end rounded-lg bg-primary px-3 py-2 text-sm text-primary-foreground'>
          {example.you}
        </div>
      ) : null}
      <JobMarkdown text={example.body} className='text-sm text-foreground/90' />
      {example.card || example.options.length ? (
        <div className='flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3'>
          {example.card ? (
            <span className='text-xs font-medium text-muted-foreground'>
              {example.card}
            </span>
          ) : null}
          {example.options.length ? (
            <div className='flex flex-wrap gap-1.5'>
              {example.options.map((option) => (
                <Badge key={option} variant='outline'>
                  {option}
                </Badge>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

/** Shows one example run, or tabs when a job includes several. */
export function JobExamples(props: { examples: JobExample[] }) {
  if (!props.examples.length) return null
  if (props.examples.length === 1) return <ExampleCard example={props.examples[0]} />
  return (
    <Tabs defaultValue='0' className='gap-3'>
      <TabsList>
        {props.examples.map((_, index) => (
          <TabsTrigger key={index} value={String(index)}>
            {index === 0 ? 'Example' : `Example ${index + 1}`}
          </TabsTrigger>
        ))}
      </TabsList>
      {props.examples.map((example, index) => (
        <TabsContent key={index} value={String(index)}>
          <ExampleCard example={example} />
        </TabsContent>
      ))}
    </Tabs>
  )
}
