import { useEffect, useState } from 'react'
import useSWR from 'swr'
import { RefreshCwIcon } from 'lucide-react'

import { Alert, AlertDescription, AlertTitle } from '../../../components/ui/alert'
import { Button } from '../../../components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardFooterActions,
  CardFooterHint,
  CardHeader,
  CardTitle,
} from '../../../components/ui/card'
import { Field, FieldLabel } from '../../../components/ui/field'
import { Input } from '../../../components/ui/input'
import { Skeleton } from '../../../components/ui/skeleton'
import type { ProjectConfigView } from '../../../schemas/projectConfig.schema'
import { apiGet, apiPost } from '../../../utils/api'

type Section = 'preview' | 'features'

/**
 * Names the config file the Project Configuration tab writes to, with a reload.
 * It renders above every section of the tab, so it owns its own config query;
 * SWR shares the cache with `ProjectConfigSettings`.
 */
export function ProjectConfigFile() {
  const { data, isLoading, mutate } = useSWR<ProjectConfigView>(
    '/api/project/config',
    (path: string) => apiGet<ProjectConfigView>({ path }),
  )
  const [reloading, setReloading] = useState(false)
  const reload = async (): Promise<void> => {
    setReloading(true)
    try {
      const next = await apiGet<ProjectConfigView>({
        path: '/api/project/config?refresh=1',
      })
      await mutate(next, false)
    } catch {
      // The config form below shows the load error.
    } finally {
      setReloading(false)
    }
  }
  return (
    <div className='flex flex-wrap items-center justify-between gap-2'>
      <div className='flex min-w-0 flex-col gap-0.5'>
        <p className='truncate font-mono text-xs text-muted-foreground'>
          {data?.file ?? 'agent-center.config.ts'}
        </p>
        <p className='text-xs text-muted-foreground'>
          Project settings are saved to this file.
        </p>
      </div>
      <Button
        type='button'
        variant='outline'
        size='sm'
        disabled={isLoading || reloading}
        onClick={() => void reload()}
      >
        <RefreshCwIcon data-icon='inline-start' />
        Reload
      </Button>
    </div>
  )
}

export function ProjectConfigSettings() {
  const { data, error, isLoading, mutate } = useSWR<ProjectConfigView>(
    '/api/project/config',
    (path: string) => apiGet<ProjectConfigView>({ path }),
  )
  // The project's npm scripts, offered as choices for the preview script.
  const { data: npmScripts } = useSWR<{ scripts: { name: string; command: string }[] }>(
    '/api/project/npm-scripts',
    (path: string) => apiGet<{ scripts: { name: string; command: string }[] }>({ path }),
  )
  const savedPreview = data?.config.preview.npmScript ?? ''
  const savedFeatures = data?.config.features.path ?? ''
  const [previewScript, setPreviewScript] = useState(savedPreview)
  const [featuresPath, setFeaturesPath] = useState(savedFeatures)
  const [saving, setSaving] = useState<Section | null>(null)
  const [actionError, setActionError] = useState('')

  useEffect(() => {
    setPreviewScript(savedPreview)
    setFeaturesPath(savedFeatures)
  }, [savedFeatures, savedPreview])

  const refresh = async (): Promise<void> => {
    const next = await apiGet<ProjectConfigView>({
      path: '/api/project/config?refresh=1',
    })
    await mutate(next, false)
  }
  const save = async (section: Section, body: unknown): Promise<void> => {
    setSaving(section)
    setActionError('')
    try {
      await apiPost({ path: '/api/project/config', body })
      await refresh()
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setSaving(null)
    }
  }
  const savePreview = (): void => {
    void save('preview', {
      preview: { npmScript: previewScript.trim() || null },
    })
  }
  const saveFeatures = (): void => {
    const path = featuresPath.trim()
    if (!path) {
      setActionError('Enter a features folder.')
      return
    }
    void save('features', { features: { path } })
  }

  if (isLoading && !data)
    return (
      <div className='flex flex-col gap-4' role='status' aria-label='Loading settings'>
        <Skeleton className='h-40 w-full' />
        <Skeleton className='h-40 w-full' />
      </div>
    )

  const previewDirty = previewScript.trim() !== savedPreview
  const featuresDirty = featuresPath.trim() !== savedFeatures

  return (
    <div className='flex flex-col gap-4'>
      {error ? (
        <Alert variant='destructive'>
          <AlertTitle>Could not load project configuration</AlertTitle>
          <AlertDescription>{String(error)}</AlertDescription>
        </Alert>
      ) : null}
      {actionError ? (
        <p role='alert' className='text-sm text-destructive'>
          {actionError}
        </p>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Preview</CardTitle>
          <CardDescription>How Agent Center starts the project preview.</CardDescription>
        </CardHeader>
        <CardContent className='flex flex-col gap-4'>
          <Field>
            <FieldLabel htmlFor='preview-npm-script'>NPM script</FieldLabel>
            <Input
              id='preview-npm-script'
              className='border-border bg-background dark:border-input dark:bg-input/30'
              value={previewScript}
              placeholder='dev'
              options={(npmScripts?.scripts ?? []).map((script) => ({
                value: script.name,
                description: script.command,
              }))}
              onChange={(event) => setPreviewScript(event.target.value)}
            />
          </Field>
        </CardContent>
        <CardFooter>
          <CardFooterHint>
            Runs with <code>npm run &lt;script&gt;</code>.
          </CardFooterHint>
          <CardFooterActions>
            <Button
              type='button'
              size='sm'
              disabled={!previewDirty || saving !== null}
              onClick={savePreview}
            >
              {saving === 'preview' ? 'Saving…' : 'Save'}
            </Button>
          </CardFooterActions>
        </CardFooter>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Features</CardTitle>
          <CardDescription>Where feature definitions are stored.</CardDescription>
        </CardHeader>
        <CardContent className='flex flex-col gap-4'>
          <Field>
            <FieldLabel htmlFor='features-path'>Path</FieldLabel>
            <Input
              id='features-path'
              className='border-border bg-background dark:border-input dark:bg-input/30'
              value={featuresPath}
              placeholder='features'
              onChange={(event) => setFeaturesPath(event.target.value)}
            />
          </Field>
        </CardContent>
        <CardFooter>
          <CardFooterHint>
            Relative to the project root. Defaults to <code>features</code>.
          </CardFooterHint>
          <CardFooterActions>
            <Button
              type='button'
              size='sm'
              disabled={!featuresDirty || saving !== null}
              onClick={saveFeatures}
            >
              {saving === 'features' ? 'Saving…' : 'Save'}
            </Button>
          </CardFooterActions>
        </CardFooter>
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
