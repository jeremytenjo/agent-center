import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '../../../../components/ui/select'
import { undoSendSecondsSchema } from '../../../../schemas/email.schema'
import { useState } from 'react'
import useSWR from 'swr'

import { Badge } from '../../../../components/ui/badge'
import { Button } from '../../../../components/ui/button'
import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import { Skeleton } from '../../../../components/ui/skeleton'
import { ErrorState } from '../../../../components/ui/Ui'
import { DefaultModelRow } from '../../../../pages/AgentModelsPage/DefaultModelRow/DefaultModelRow'
import {
  emailSettingsViewSchema,
  type EmailSettingsView,
  type UpdateEmailSettings,
} from '../../../../schemas/email.schema'
import { apiGet, apiPost } from '../../../../utils/api/api/api'

const SETTINGS_PATH = '/api/email/settings'

/**
 * Email settings shared by every Agent Center window: the model and effort the
 * email agent uses when you ask it to find an email.
 */
export function EmailSettings() {
  const settings = useSWR<EmailSettingsView>(SETTINGS_PATH, (path: string) =>
    apiGet({ path, schema: emailSettingsViewSchema }),
  )
  const [saving, setSaving] = useState<keyof UpdateEmailSettings | null>(null)
  const [error, setError] = useState<string | null>(null)

  const save = async (
    field: keyof UpdateEmailSettings,
    input: UpdateEmailSettings,
  ): Promise<void> => {
    setSaving(field)
    setError(null)
    try {
      const next = await apiPost({
        path: SETTINGS_PATH,
        body: input,
        schema: emailSettingsViewSchema,
      })
      await settings.mutate(next, { revalidate: false })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setSaving(null)
    }
  }

  if (settings.error)
    return (
      <ErrorState
        message={
          settings.error instanceof Error
            ? settings.error.message
            : String(settings.error)
        }
        onRetry={() => void settings.mutate()}
      />
    )
  if (!settings.data) {
    return (
      <div role='status' aria-label='Loading email settings' className='@container'>
        <div className='flex flex-col gap-4 rounded-xl border border-border/60 bg-card px-4 py-3 @[640px]:flex-row @[640px]:items-center @[640px]:gap-5'>
          <div className='flex min-w-0 flex-1 flex-col gap-1.5'>
            <div className='flex items-center gap-2'>
              <Skeleton className='h-4 w-36' />
              <Skeleton className='h-5 w-14 rounded-full' />
            </div>
            <Skeleton className='h-3.5 w-full max-w-md' />
            <Skeleton className='h-3.5 w-3/4 max-w-sm' />
          </div>
          <span
            className='hidden h-10 w-px shrink-0 bg-border @[640px]:block'
            aria-hidden='true'
          />
          <div className='flex shrink-0 flex-wrap items-end gap-4'>
            <div className='flex w-full flex-col gap-1.5 @[480px]:w-56'>
              <Skeleton className='h-3.5 w-10' />
              <Skeleton className='h-8 w-full rounded-md' />
            </div>
            <div className='flex w-32 flex-col gap-1.5'>
              <Skeleton className='h-3.5 w-10' />
              <Skeleton className='h-8 w-full rounded-md' />
            </div>
          </div>
        </div>
      </div>
    )
  }

  const { agentSearch, models } = settings.data
  return (
    <div className='flex flex-col gap-3'>
      <div className='flex items-center justify-between gap-3'>
        <div>
          <div className='text-sm font-medium'>Undo Send</div>
          <p className='text-xs text-muted-foreground'>
            How long to hold outgoing email before sending.
          </p>
        </div>
        <Select
          disabled={saving !== null}
          value={String(settings.data.undoSendSeconds ?? 10)}
          onValueChange={(value) =>
            void save('undoSendSeconds', {
              undoSendSeconds: undoSendSecondsSchema.parse(Number(value)),
            })
          }
        >
          <SelectTrigger aria-label='Undo Send'>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {[0, 5, 10, 20, 30].map((seconds) => (
              <SelectItem key={seconds} value={String(seconds)}>
                {seconds ? seconds + ' seconds' : 'Off'}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <DefaultModelRow
        title='Email agent model'
        badges={
          agentSearch.usesDefault ? <Badge variant='secondary'>Default</Badge> : null
        }
        description='Used when you ask the agent to find an email. It reads the top matching emails in full, so a model with a large context works best.'
        modelId={agentSearch.modelId}
        models={models}
        onModelChange={(value) =>
          void save('agentSearchModelId', { agentSearchModelId: value })
        }
        modelDisabled={saving !== null || models.length === 0}
        modelAriaLabel='Email agent model'
        effort={agentSearch.effort}
        efforts={agentSearch.efforts}
        onEffortChange={(value) =>
          void save('agentSearchEffort', { agentSearchEffort: value })
        }
        effortDisabled={saving !== null || models.length === 0}
        effortAriaLabel='Email agent effort'
        footer={
          agentSearch.usesDefault ? null : (
            <Button
              size='sm'
              variant='outline'
              disabled={saving !== null}
              onClick={() =>
                void save('agentSearchModelId', { agentSearchModelId: null })
              }
            >
              Reset to default
            </Button>
          )
        }
      />
      {models.length === 0 ? (
        <p className='text-xs text-pretty text-muted-foreground'>
          Enable a model in AI Providers to choose one for email.
        </p>
      ) : null}
      {error ? <ErrorMessage size='sm' message={error} /> : null}
    </div>
  )
}
