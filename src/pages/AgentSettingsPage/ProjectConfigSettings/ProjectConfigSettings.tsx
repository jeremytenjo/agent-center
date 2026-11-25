import { useRef, useState } from 'react'
import useSWR from 'swr'
import { RefreshCwIcon } from 'lucide-react'

import { FileEdit } from '../../../components/FileEdit/FileEdit'
import { Alert, AlertDescription, AlertTitle } from '../../../components/ui/alert'
import { Button } from '../../../components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../../components/ui/card'
import { Skeleton } from '../../../components/ui/skeleton'
import type { ProjectConfigView } from '../../../schemas/projectConfig.schema'
import { apiGet } from '../../../utils/api'

export function ProjectConfigSettings() {
  const save = useRef<(() => void) | null>(null)
  const [dirty, setDirty] = useState(false)
  const [revision, setRevision] = useState(0)
  const { data, error, isLoading, mutate } = useSWR<ProjectConfigView>(
    '/api/project/config',
    (path: string) => apiGet<ProjectConfigView>({ path }),
  )
  const refresh = async (): Promise<void> => {
    const next = await apiGet<ProjectConfigView>({
      path: '/api/project/config?refresh=1',
    })
    await mutate(next, false)
  }
  return (
    <div className='flex flex-col gap-4'>
      {error ? (
        <Alert variant='destructive'>
          <AlertTitle>Could not load project configuration</AlertTitle>
          <AlertDescription>{String(error)}</AlertDescription>
        </Alert>
      ) : null}

      <Card className='overflow-hidden'>
        <CardHeader className='flex flex-row items-start justify-between gap-3 border-b border-border'>
          <div className='flex min-w-0 flex-col gap-1'>
            <CardTitle>Configuration file</CardTitle>
            <CardDescription className='truncate font-mono text-xs'>
              {data?.file ?? 'No agent-center.config.ts found'}
            </CardDescription>
          </div>
          <div className='flex shrink-0 items-center gap-2'>
            {dirty ? (
              <span className='text-xs text-muted-foreground'>Unsaved changes</span>
            ) : null}
            <Button
              type='button'
              variant='outline'
              size='sm'
              disabled={isLoading}
              onClick={() => {
                setRevision((value) => value + 1)
                void refresh().catch(() => undefined)
              }}
            >
              <RefreshCwIcon data-icon='inline-start' />
              Reload
            </Button>
            <Button
              type='button'
              size='sm'
              disabled={!dirty || !data?.file}
              onClick={() => save.current?.()}
            >
              Save
            </Button>
          </div>
        </CardHeader>
        {isLoading ? (
          <CardContent className='flex flex-col gap-2'>
            <Skeleton className='h-4 w-64' />
            <Skeleton className='h-4 w-48' />
            <Skeleton className='h-4 w-56' />
          </CardContent>
        ) : data?.file ? (
          <div className='h-[min(60vh,680px)] min-h-[420px]'>
            <FileEdit
              key={`${data.file}:${revision}`}
              path={data.file}
              line={1}
              onDirtyChange={setDirty}
              saveRef={save}
              onSaved={() => {
                setDirty(false)
                void refresh().catch(() => undefined)
              }}
            />
          </div>
        ) : (
          <CardContent className='flex flex-col gap-3 text-sm'>
            <div>
              <p className='font-medium'>No project config yet</p>
              <p className='mt-1 text-muted-foreground'>
                Add <code>agent-center.config.ts</code> anywhere in the project, for
                example under <code>integrations/agent-center/</code>.
              </p>
            </div>
            <pre className='overflow-auto rounded-lg border border-border bg-muted/30 p-3 text-xs'>
              {`export default {\n  preview: { npmScript: 'dev', envFile: '.env.local' },\n  features: { path: 'features' },\n}`}
            </pre>
          </CardContent>
        )}
      </Card>

      {data?.warnings.map((warning) => (
        <Alert key={warning}>
          <AlertTitle>Configuration warning</AlertTitle>
          <AlertDescription>{warning}</AlertDescription>
        </Alert>
      ))}
      {data?.diagnostics.map((diagnostic, index) => (
        <Alert
          key={`${diagnostic.code}-${diagnostic.file}-${index}`}
          variant='destructive'
        >
          <AlertTitle>
            {diagnostic.file}
            {diagnostic.line ? `:${diagnostic.line}` : ''}
          </AlertTitle>
          <AlertDescription>{diagnostic.message}</AlertDescription>
        </Alert>
      ))}
    </div>
  )
}
