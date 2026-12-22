import { useState, type ReactElement } from 'react'

import { FileSearch } from '@agent-center/modules/workspace/ui/FileSearch/FileSearch'
import { Alert, AlertDescription, AlertTitle } from '../../../components/ui/alert'
import { Button } from '../../../components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../../components/ui/card'
import { Field, FieldDescription, FieldLabel } from '../../../components/ui/field'
import { apiUrl } from '@agent-center/utils/api/api/api'

const isLogoImage = (path: string): boolean => /\.(png|ico|jpe?g|webp|svg)$/i.test(path)

export function ProjectLogoSettings(props: {
  logoPath: string
  onLogoPathChange: (path: string) => void
  disabled?: boolean
  saveError?: string
}): ReactElement {
  const [pickerOpen, setPickerOpen] = useState(false)
  const [previewError, setPreviewError] = useState(false)
  const preview = props.logoPath
    ? apiUrl(
        `/api/project/media?path=${encodeURIComponent(props.logoPath)}&workspace=main`,
      )
    : undefined

  return (
    <Card>
      <CardHeader>
        <CardTitle>Project logo</CardTitle>
        <CardDescription>
          Maps to <code className='text-xs'>project</code> in{' '}
          <code className='text-xs'>agent-center.config.ts</code>.
        </CardDescription>
      </CardHeader>
      <CardContent className='flex flex-col gap-4'>
        {props.saveError ? (
          <Alert variant='destructive'>
            <AlertTitle>Could not save</AlertTitle>
            <AlertDescription className='text-pretty'>{props.saveError}</AlertDescription>
          </Alert>
        ) : null}
        {preview && !previewError ? (
          <img
            src={preview}
            alt='Selected project logo preview'
            className='size-20 rounded-md object-contain'
            onError={() => setPreviewError(true)}
          />
        ) : (
          <p className='text-sm text-muted-foreground'>
            {previewError ? 'Could not preview this image.' : 'No project logo set.'}
          </p>
        )}
        <Field>
          <FieldLabel>
            Logo path{' '}
            <span className='font-normal text-muted-foreground'>(optional)</span>
          </FieldLabel>
          <Button
            type='button'
            variant='outline'
            className='w-full justify-start'
            disabled={props.disabled}
            onClick={() => setPickerOpen(true)}
          >
            <span className='truncate'>{props.logoPath || 'Choose a project image'}</span>
          </Button>
          <FieldDescription>
            PNG, ICO, JPG, WebP, or SVG from this project.
          </FieldDescription>
        </Field>
        <FileSearch
          open={pickerOpen}
          onOpenChange={setPickerOpen}
          workspaceId='main'
          accept={isLogoImage}
          onSelect={(path) => {
            props.onLogoPathChange(path)
            setPreviewError(false)
          }}
        />
      </CardContent>
    </Card>
  )
}
