import { Button } from '../../../../../components/ui/button'
import { Badge } from '../../../../../components/ui/badge'
import { WritingStudioListSkeleton } from '../WritingStudioSkeleton/WritingStudioSkeleton'
import { TabsContent } from '../../../../../components/ui/tabs'
import { StudioError } from '../StudioControls'
import type { WritingStudioModel } from '../WritingStudioModel/useWritingStudio/useWritingStudio'

/** Content strategies: the structure and guidance a format uses. */
export function ContentStrategiesTab(props: { writingStudio: WritingStudioModel }) {
  const {
    busy,
    selected,
    choose,
    pageNavigation,
    renderHistory,
    version,
    change,
    open,
    newStrategy,
    strategies,
    strategy,
  } = props.writingStudio
  return (
    <TabsContent value='strategies' className='flex flex-col gap-3'>
      <Button size='sm' className='self-start' onClick={newStrategy}>
        New content strategy
      </Button>
      <p className='text-xs text-muted-foreground'>
        Strategies guide format, audience and destination. Use the writing profile to set
        the voice.
      </p>
      <StudioError error={strategies.error} />
      {strategies.isLoading && <WritingStudioListSkeleton kind='rows' />}
      {strategies.data?.strategies.map((item) => (
        <Button
          key={item.id}
          size='sm'
          variant={selected === item.id ? 'secondary' : 'ghost'}
          className='justify-start'
          onClick={() => choose(item.id)}
        >
          {item.config.name}
          <Badge variant='outline'>{item.config.format}</Badge>
          {item.config.destination && (
            <Badge variant='outline'>{item.config.destination}</Badge>
          )}
          {item.archived && <Badge variant='outline'>Archived</Badge>}
        </Button>
      ))}
      {pageNavigation(strategies.data?.strategies.length ?? 0)}
      {strategy && (
        <div className='flex flex-col gap-3 border-t pt-3'>
          <h3 className='font-medium'>{strategy.config.name}</h3>
          {renderHistory()}
          <p>{strategy.config.description}</p>
          {version !== undefined && (
            <pre className='whitespace-pre-wrap break-words text-xs'>
              {JSON.stringify(strategy.config, null, 2)}
            </pre>
          )}
          <div className='flex flex-wrap gap-2'>
            <Button
              size='sm'
              variant='outline'
              disabled={strategy.archived || version !== undefined}
              onClick={() =>
                open({ kind: 'strategy', id: strategy.id, value: strategy.config })
              }
            >
              Edit strategy
            </Button>
            <Button
              size='sm'
              variant='outline'
              disabled={busy}
              onClick={() =>
                change(
                  strategy.archived ? 'strategy.restore' : 'strategy.archive',
                  { id: strategy.id },
                  strategy.archived ? 'Strategy restored.' : 'Strategy archived.',
                )
              }
            >
              {strategy.archived ? 'Restore strategy' : 'Archive strategy'}
            </Button>
          </div>
        </div>
      )}
    </TabsContent>
  )
}
