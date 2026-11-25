import { useRef, useState } from 'react'
import useSWR from 'swr'
import { RefreshCwIcon } from 'lucide-react'

import { FileEdit } from '../../../components/FileEdit/FileEdit'
import { Badge } from '../../../components/ui/Ui'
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

const previewLabel = (view: ProjectConfigView): string => {
  const preview = view.config.preview
  if (preview.command) return `${preview.command} ${(preview.args ?? []).join(' ')}`
  if (preview.npmScript) return `npm run ${preview.npmScript}`
  if (preview.script) return `npm run ${preview.script}`
  return 'Auto: web or dev npm script'
}

export function ProjectConfigSettings() {
  const save = useRef<(() => void) | null>(null)
  const [dirty, setDirty] = useState(false)
  const { data, error, isLoading, mutate } = useSWR<ProjectConfigView>(
    '/api/project/config',
    (path: string) => apiGet<ProjectConfigView>({ path }),
  )
  const reload = async (): Promise<void> => {
    const next = await apiGet<ProjectConfigView>({
      path: '/api/project/config?refresh=1',
    })
    await mutate(next, false)
  }
  const invalid = Boolean(data?.diagnostics.length)
  const tone = invalid ? 'bad' : data?.source === 'config' ? 'good' : 'neutral'
  const status = invalid
    ? 'Invalid'
    : data?.source === 'config'
      ? 'Configured'
      : 'Defaults'
  return (
    <div className='flex flex-col gap-6'>
      <Card>
        <CardHeader>
          <div className='flex flex-wrap items-start justify-between gap-3'>
            <div className='flex flex-col gap-1'>
              <CardTitle>Project configuration</CardTitle>
              <CardDescription>
                Read from any <code>agent-center.config.ts</code> in this project.
              </CardDescription>
            </div>
            <div className='flex items-center gap-2'>
              {data ? <Badge tone={tone}>{status}</Badge> : null}
              <Button
                type='button'
                variant='outline'
                size='sm'
                disabled={isLoading}
                onClick={() => void reload().catch(() => undefined)}
              >
                <RefreshCwIcon data-icon='inline-start' />
                Reload
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className='flex flex-col gap-4'>
          {error ? (
            <Alert variant='destructive'>
              <AlertTitle>Could not load project configuration</AlertTitle>
              <AlertDescription>{String(error)}</AlertDescription>
            </Alert>
          ) : null}
          {isLoading ? (
            <div className='flex flex-col gap-2'>
              <Skeleton className='h-4 w-64' />
              <Skeleton className='h-4 w-48' />
              <Skeleton className='h-4 w-56' />
            </div>
          ) : null}
          {data ? (
            <dl className='grid gap-3 text-sm sm:grid-cols-[12rem_1fr]'>
              <dt className='text-muted-foreground'>Config file</dt>
              <dd className='font-mono text-xs break-all'>
                {data.configFile ?? data.file ?? 'None (defaults)'}
              </dd>
              <dt className='text-muted-foreground'>Features folder</dt>
              <dd className='font-mono text-xs break-all'>
                {data.config.features.fullPath ?? data.config.features.path}
                <span className='ml-2 font-sans text-muted-foreground'>
                  {data.config.features.exists ? 'exists' : 'created on first feature'}
                </span>
              </dd>
              <dt className='text-muted-foreground'>Preview</dt>
              <dd className='font-mono text-xs'>{previewLabel(data)}</dd>
              <dt className='text-muted-foreground'>Environment</dt>
              <dd className='font-mono text-xs'>
                {data.config.preview.envFile ?? 'No env file'}
                {data.config.preview.envKeys.length
                  ? ` · ${data.config.preview.envKeys.join(', ')}`
                  : ''}
              </dd>
              <dt className='text-muted-foreground'>Agent worktrees</dt>
              <dd>
                {data.config.workspaces.agentWorktrees === null
                  ? 'Default: shared workspace'
                  : data.config.workspaces.agentWorktrees
                    ? 'Each conversation gets a worktree'
                    : 'Conversations share the project root'}
              </dd>
            </dl>
          ) : null}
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
        </CardContent>
      </Card>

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
              size='sm'
              disabled={!dirty || !data?.file}
              onClick={() => save.current?.()}
            >
              Save
            </Button>
          </div>
        </CardHeader>
        {data?.file ? (
          <div className='h-[min(60vh,680px)] min-h-[420px]'>
            <FileEdit
              key={data.file}
              path={data.file}
              line={1}
              onDirtyChange={setDirty}
              saveRef={save}
              onSaved={() => {
                setDirty(false)
                void reload().catch(() => undefined)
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
              {`export default {\n  preview: { npmScript: 'dev', envFile: '.env.local' },\n  features: { path: 'features' },\n  workspaces: { agentWorktrees: false },\n}`}
            </pre>
          </CardContent>
        )}
      </Card>
    </div>
  )
}
