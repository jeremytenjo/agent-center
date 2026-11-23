import { useEffect, useState } from 'react'
import useSWR, { mutate } from 'swr'

import { Button } from '../../../components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../../components/ui/card'
import { Field, FieldDescription, FieldLabel } from '../../../components/ui/field'
import { Input } from '../../../components/ui/input'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../components/ui/select'
import { apiGet } from '../../../utils/api'

const defaultPattern = '**/**/favicon.*'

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
  const [pattern, setPattern] = useState(defaultPattern)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const {
    data: files,
    error: filesError,
    isLoading: filesLoading,
  } = useSWR<{
    files: string[]
    truncated: boolean
  }>(pickerOpen ? '/api/project/file-search' : null, (path: string) =>
    apiGet<{ files: string[]; truncated: boolean }>({ path }),
  )
  const images = (files?.files ?? []).filter((file) =>
    /\.(png|ico|jpe?g|webp|svg)$/i.test(file),
  )

  useEffect(() => {
    setPattern(project?.logoPattern ?? defaultPattern)
    setError('')
    setSaved(false)
  }, [projectPath, project?.logoPattern])

  if (!window.agentCenterDesktop) return null
  return (
    <Card>
      <CardHeader>
        <CardTitle>Project logo</CardTitle>
        <CardDescription>Choose an image from this project for its logo.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {project ? (
          <div className="flex items-center gap-3 text-sm text-muted-foreground">
            {project.favicon ? (
              <img
                src={project.favicon}
                alt="Current project logo"
                className="size-10 rounded-md object-contain"
              />
            ) : (
              <span>No image matches the saved pattern.</span>
            )}
          </div>
        ) : null}
        <Field>
          <FieldLabel htmlFor="project-logo-file">Project image</FieldLabel>
          <Select
            open={pickerOpen}
            onOpenChange={setPickerOpen}
            onValueChange={(file) => {
              setPattern(`regex:^${file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`)
              setError('')
              setSaved(false)
            }}
            disabled={!project || saving}
          >
            <SelectTrigger id="project-logo-file" className="w-full">
              <SelectValue placeholder="Choose a project image" />
            </SelectTrigger>
            <SelectContent position="popper">
              <SelectGroup>
                {images.map((file) => (
                  <SelectItem key={file} value={file}>
                    {file}
                  </SelectItem>
                ))}
                {images.length === 0 ? (
                  <SelectItem disabled value="__no_images__">
                    {filesLoading
                      ? 'Loading images…'
                      : filesError
                        ? 'Could not load project files'
                        : 'No images found'}
                  </SelectItem>
                ) : null}
              </SelectGroup>
            </SelectContent>
          </Select>
          {files?.truncated ? (
            <FieldDescription>Showing a limited file index.</FieldDescription>
          ) : null}
        </Field>
        <form
          className="flex flex-col items-start gap-3 sm:flex-row sm:items-end"
          onSubmit={(event) => {
            event.preventDefault()
            setSaving(true)
            setError('')
            setSaved(false)
            void window.agentCenterDesktop
              ?.setProjectLogoPattern(pattern)
              .then(async (result) => {
                setPattern(result.pattern)
                await mutate('desktop:projects')
                setSaved(true)
              })
              .catch((failure: unknown) =>
                setError(failure instanceof Error ? failure.message : String(failure)),
              )
              .finally(() => setSaving(false))
          }}
        >
          <Field className="min-w-0 flex-1" data-invalid={Boolean(error)}>
            <FieldLabel htmlFor="project-logo-pattern">Logo path pattern</FieldLabel>
            <Input
              id="project-logo-pattern"
              value={pattern}
              onChange={(event) => {
                setPattern(event.target.value)
                setSaved(false)
              }}
              placeholder={defaultPattern}
              aria-invalid={Boolean(error)}
              aria-describedby="project-logo-pattern-help"
              disabled={!project || saving}
            />
            <FieldDescription id="project-logo-pattern-help">
              Use a project-relative glob, or prefix a regular expression with{' '}
              <code>regex:</code>. The first matching image is used.
            </FieldDescription>
            {error ? (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : null}
            {saved ? (
              <p role="status" className="text-sm text-muted-foreground">
                Saved.
              </p>
            ) : null}
          </Field>
          <Button
            type="submit"
            disabled={
              !project || saving || pattern === (project.logoPattern ?? defaultPattern)
            }
          >
            {saving ? 'Saving…' : 'Save'}
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}
