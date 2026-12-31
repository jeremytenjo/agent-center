import { DailySchedulingFields } from './DailySchedulingFields'
import { useState } from 'react'
import useSWR from 'swr'
import {
  contentSchedulingViewSchema,
  type ContentSchedulingOverrides,
} from '../../../../../schemas/contentScheduling.schema'
import { apiPost } from '../../../../../utils/api/api/api'
import { desktopBridge } from '../../../../../utils/host/host/host'
import { Button } from '../../../../../components/ui/button'
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
} from '../../../../../components/ui/card'
import { StudioError } from '../../ContentStudio/StudioControls'
import { confirmPublishing } from '../../ContentStudio/Publishing/publishingApi'

export function DailySchedulingSettings(props: { projectId?: string }) {
  const view = useSWR(['content-scheduling', props.projectId ?? 'global'], () =>
    apiPost({
      path: '/api/content/publishing',
      body: { operation: 'scheduling-settings', projectId: props.projectId },
      schema: contentSchedulingViewSchema,
    }),
  )
  const [draft, setDraft] = useState<ContentSchedulingOverrides | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>()
  const data = view.data
  const settings = draft ?? (props.projectId ? data?.overrides : data?.defaults) ?? {}
  const effective = { ...data?.defaults, ...settings }
  const change = (patch: ContentSchedulingOverrides) =>
    setDraft({ ...settings, ...patch })
  const reset = (key: keyof ContentSchedulingOverrides) => {
    const next = { ...settings }
    delete next[key]
    setDraft(next)
  }
  const save = async () => {
    setBusy(true)
    setError(undefined)
    try {
      const request = {
        operation: 'set-scheduling-settings' as const,
        projectId: props.projectId,
        settings,
      }
      // The desktop app asks for a native confirmation; a phone saves directly.
      const { result } = desktopBridge()?.confirmPublishing
        ? await confirmPublishing({ request })
        : await apiPost({ path: '/api/content/publishing', body: request }).then(() => ({
            result: { cancelled: false },
          }))
      if (!result.cancelled) {
        await view.mutate()
        setDraft(null)
      }
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Card size='sm'>
      <CardHeader className='gap-4'>
        <CardTitle>Daily content routine</CardTitle>
        <CardDescription>
          {props.projectId
            ? 'Customize this project or inherit global defaults. Changes apply to future generation runs.'
            : 'Default daily routine for projects. Projects can override each setting.'}{' '}
          Drafts use your Content Agent and writing preferences. Planned posts follow the
          automatic scheduling setting.
        </CardDescription>
        <StudioError error={error ?? view.error} />
        {data ? (
          <fieldset disabled={busy} className='flex flex-col gap-4'>
            <DailySchedulingFields
              project={Boolean(props.projectId)}
              settings={settings}
              effective={effective}
              busy={busy}
              change={change}
              reset={reset}
            />
            <p className='text-sm text-muted-foreground'>
              At the generation time, one Content Agent drafts posts from that day’s work
              and schedules them into the next open posting times, filling each day up to
              its post count. Enable “Run this project’s content automation on this Mac”
              on just one Mac.
            </p>
            <div className='flex gap-2'>
              <Button disabled={draft === null} onClick={() => void save()}>
                {busy ? 'Saving…' : 'Save routine'}
              </Button>
              {props.projectId ? (
                <Button variant='outline' onClick={() => setDraft({})}>
                  Reset all to global defaults
                </Button>
              ) : null}
            </div>
          </fieldset>
        ) : (
          <p>Loading scheduling settings…</p>
        )}
        {data?.nextAt ? (
          <p className='text-sm text-muted-foreground'>
            Next generation: {new Date(data.nextAt).toLocaleString()} (your local time)
          </p>
        ) : null}
        {data?.lastRun ? (
          <p className='text-sm text-muted-foreground'>
            Last run: {data.lastRun.day} — {data.lastRun.status}
            {data.lastRun.error ? `: ${data.lastRun.error}` : ''}
          </p>
        ) : null}
      </CardHeader>
    </Card>
  )
}
