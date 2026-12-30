import { Button } from '../../../../../components/ui/button'
import { Input } from '../../../../../components/ui/input'
import { Switch } from '../../../../../components/ui/switch'
import type { ContentSchedulingOverrides } from '../../../../../schemas/contentScheduling.schema'

export function DailySchedulingFields(props: {
  project: boolean
  settings: ContentSchedulingOverrides
  effective: ContentSchedulingOverrides
  busy: boolean
  change: (patch: ContentSchedulingOverrides) => void
  reset: (key: keyof ContentSchedulingOverrides) => void
}) {
  const { settings, effective, busy, change, reset } = props
  const inheritance = (key: keyof ContentSchedulingOverrides) =>
    props.project ? (
      <div className='text-xs text-muted-foreground'>
        {settings[key] === undefined ? (
          'Using global default'
        ) : (
          <Button variant='ghost' size='sm' disabled={busy} onClick={() => reset(key)}>
            Use global default
          </Button>
        )}
      </div>
    ) : null
  return (
    <>
      <div>
        <label className='flex items-center justify-between gap-3'>
          Daily automation
          <Switch
            aria-label='Daily automation'
            checked={effective.enabled ?? false}
            onCheckedChange={(enabled) => change({ enabled })}
          />
        </label>
        {inheritance('enabled')}
      </div>
      <div className='flex flex-col gap-2'>
        <label>
          Posts per day
          <Input
            aria-label='Posts per day'
            type='number'
            min={1}
            max={24}
            value={effective.postingTimes?.length ?? 1}
            onChange={(event) => {
              const count = Math.max(1, Math.min(24, Number(event.target.value) || 1))
              const times = [...(effective.postingTimes ?? ['09:00'])]
              const available = Array.from(
                { length: 24 },
                (_, hour) => `${String(hour).padStart(2, '0')}:00`,
              ).filter((time) => !times.includes(time))
              change({ postingTimes: [...times, ...available].slice(0, count) })
            }}
          />
        </label>
        <div className='flex flex-wrap gap-2'>
          {effective.postingTimes?.map((time, index) => (
            <label key={index}>
              Post {index + 1}
              <Input
                aria-label={`Post ${index + 1} time`}
                type='time'
                value={time}
                onChange={(event) =>
                  change({
                    postingTimes: effective.postingTimes!.map((old, at) =>
                      at === index ? event.target.value : old,
                    ),
                  })
                }
              />
            </label>
          ))}
        </div>
        {inheritance('postingTimes')}
      </div>
      <div>
        <label>
          Generate drafts at
          <Input
            aria-label='Generate drafts at'
            type='time'
            value={effective.generationTime ?? ''}
            onChange={(event) => change({ generationTime: event.target.value })}
          />
        </label>
        {inheritance('generationTime')}
      </div>
      <div>
        <label>
          Time zone
          <Input
            aria-label='Time zone'
            value={effective.timeZone ?? ''}
            placeholder='America/Toronto'
            onChange={(event) => change({ timeZone: event.target.value })}
          />
        </label>
        {inheritance('timeZone')}
      </div>
    </>
  )
}
