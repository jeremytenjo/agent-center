import { useEffect, useState } from 'react'
import useSWR, { mutate } from 'swr'

import { FileSearch } from '../../../components/FileSearch/FileSearch'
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
import { apiGet, apiUrl } from '../../../utils/api'

const isLogoImage = (path: string): boolean => /\.(png|ico|jpe?g|webp|svg)$/i.test(path)

export function ProjectLogoSettings() {
  const { data: workspaces } = useSWR<{ workspaces: { path: string; main: boolean }[] }>(
    '/api/project/workspaces',
    (path: string) => apiGet<{ workspaces: { path: string; main: boolean }[] }>({ path }),
  )
  const { data: projects } = useSWR('desktop:projects', async () =>
    window.agentCenterDesktop?.listProjects(),
  )
  const projectPath = workspaces?.workspaces.find((workspace) => workspace.main)?.path
  const project = projects?.projects.find((item) => item.path === projectPath)
  const [logoPath, setLogoPath] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [previewError, setPreviewError] = useState(false)

  useEffect(() => {
    setLogoPath(project?.logoPath ?? '')
    setError('')
    setPreviewError(false)
  }, [projectPath, project?.logoPath])

  if (!window.agentCenterDesktop) return null
  const preview = logoPath
    ? apiUrl(`/api/project/media?path=${encodeURIComponent(logoPath)}&workspace=main`)
    : project?.favicon
  return (
    <Card>
      <CardHeader>
        <CardTitle>Project logo</CardTitle>
        <CardDescription>Choose an image from this project for its logo.</CardDescription>
      </CardHeader>
      <CardContent className='flex flex-col gap-4'>
        {preview && !previewError ? (
          <img
            src={preview}
            alt='Selected project logo preview'
            className='size-20 rounded-md object-contain'
            onError={() => setPreviewError(true)}
          />
        ) : (
          <p className='text-sm text-muted-foreground'>
            {previewError ? 'Could not preview this image.' : 'No project logo found.'}
          </p>
        )}
        <Field data-invalid={Boolean(error)}>
          <FieldLabel>Project image</FieldLabel>
          <Button
            type='button'
            variant='outline'
            className='w-full justify-start'
            disabled={!project || saving}
            onClick={() => setPickerOpen(true)}
          >
            <span className='truncate'>{logoPath || 'Choose a project image'}</span>
          </Button>
          {error ? (
            <p role='alert' className='text-sm text-destructive'>
              {error}
            </p>
          ) : null}
        </Field>
        <FileSearch
          open={pickerOpen}
          onOpenChange={setPickerOpen}
          workspaceId='main'
          accept={isLogoImage}
          onSelect={(path) => {
            setLogoPath(path)
            setPreviewError(false)
            setError('')
          }}
        />
      </CardContent>
      <CardFooter>
        <CardFooterHint>PNG, ICO, JPG, WebP, or SVG from this project.</CardFooterHint>
        <CardFooterActions>
          <Button
            size='sm'
            disabled={!project || saving || !logoPath || logoPath === project.logoPath}
            onClick={() => {
              setSaving(true)
              setError('')
              void window.agentCenterDesktop
                ?.setProjectLogoPath(logoPath)
                .then(async (result) => {
                  setLogoPath(result.logoPath)
                  await mutate('desktop:projects')
                })
                .catch((failure: unknown) =>
                  setError(failure instanceof Error ? failure.message : String(failure)),
                )
                .finally(() => setSaving(false))
            }}
          >
            {saving ? 'Saving…' : 'Save'}
          </Button>
        </CardFooterActions>
      </CardFooter>
    </Card>
  )
}
