import { useEffect, useState } from 'react'
import useSWR, { useSWRConfig } from 'swr'
import { ExternalLinkIcon, RotateCcwIcon } from 'lucide-react'

import { Button } from '../../../../components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '../../../../components/ui/card'
import { Skeleton } from '../../../../components/ui/skeleton'
import { Switch } from '../../../../components/ui/switch'
import { Textarea } from '../../../../components/ui/textarea'
import { withAgentCenterParams } from '../../../../utils/navigation/agentFeatureUrl/agentFeatureUrl'
import type { WritingStyleState } from '../../core/writing/writingStyle/writingStyle'
import { StudioError } from '../ContentStudio/StudioControls'
import { writingApi } from '../ContentStudio/studioApi'

const PLACEHOLDER =
  'Describe your writing voice, tone, structure, and things to avoid.\n\nExample: Write in plain, direct first-person prose. Lead with what changed and why it matters. Avoid hype, filler, and em-dash overuse.'

/** The unsaved writing style edits and saving them, for one scope. */
function useWritingStyleSave(props: { scope: 'global' | 'project'; projectId?: string }) {
  const { mutate } = useSWRConfig()
  const [draft, setDraft] = useState<string | null>(null)
  const [override, setOverride] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [saveError, setSaveError] = useState<unknown>()
  const [savedNotice, setSavedNotice] = useState(false)

  useEffect(() => {
    setDraft(null)
    setOverride(null)
    setSaveError(undefined)
    setSavedNotice(false)
  }, [props.projectId, props.scope])

  const persist = async (next: { prompt: string; override?: boolean }) => {
    if (busy) return
    setBusy(true)
    setSaveError(undefined)
    setSavedNotice(false)
    try {
      await writingApi<{ style: WritingStyleState }>({
        projectId: props.projectId,
        body: {
          operation: 'style.save',
          scope: props.scope,
          prompt: next.prompt,
          ...(props.scope === 'project' ? { override: next.override } : {}),
        },
      })
      setDraft(null)
      setOverride(null)
      setSavedNotice(true)
      await mutate((key) => Array.isArray(key) && key[0] === 'studio-writing-style')
    } catch (failure) {
      setSaveError(failure)
    } finally {
      setBusy(false)
    }
  }

  return {
    draft,
    setDraft,
    override,
    setOverride,
    busy,
    saveError,
    savedNotice,
    setSavedNotice,
    persist,
  }
}

function WritingStyleSkeleton(props: { project: boolean }) {
  return (
    <div className='flex flex-col gap-4' aria-label='Loading writing style'>
      <Card size='sm'>
        <CardHeader>
          <div className='flex flex-wrap items-center justify-between gap-3'>
            <div className='flex flex-col gap-1.5'>
              <Skeleton className='h-4 w-28' />
              <Skeleton className='h-3.5 w-80 max-w-full' />
            </div>
            {props.project ? (
              <div className='flex items-center gap-2'>
                <Skeleton className='h-5 w-9 rounded-full' />
                <Skeleton className='h-3.5 w-28' />
              </div>
            ) : null}
          </div>
        </CardHeader>
        <CardContent>
          <Skeleton className='h-48 w-full rounded-md' />
        </CardContent>
        <CardFooter>
          <Skeleton className='h-8 w-24 rounded-md' />
        </CardFooter>
      </Card>
    </div>
  )
}

/** The global style a project inherits, or how to set one. */
function InheritedWritingStyle(props: { prompt: string }) {
  return props.prompt.trim() ? (
    <div className='flex flex-col gap-2'>
      <p className='text-xs font-medium text-muted-foreground'>Global writing style</p>
      <div className='rounded-lg border bg-muted/40 px-3 py-2.5 text-sm whitespace-pre-wrap text-foreground/90'>
        {props.prompt}
      </div>
    </div>
  ) : (
    <p className='text-sm text-muted-foreground'>
      No global writing style set yet. Set one in Agent Center settings, or turn on the
      override above for this project.
    </p>
  )
}

/**
 * Single editable writing-style prompt.
 * - `scope="global"`: edits the shared writing style used across all projects.
 * - `scope="project"`: inherits the global style by default, with a toggle to
 *   override it for this project only.
 */
export function WritingStyleSettings(props: {
  scope: 'global' | 'project'
  projectId?: string
  active?: boolean
}) {
  const active = props.active ?? true
  const { data, error, isLoading } = useSWR<{ style: WritingStyleState }>(
    active ? ['studio-writing-style', props.scope, props.projectId ?? 'global'] : null,
    () => writingApi({ projectId: props.projectId, body: { operation: 'style.get' } }),
  )
  const style = data?.style
  const isProject = props.scope === 'project'
  const {
    draft,
    setDraft,
    override,
    setOverride,
    busy,
    saveError,
    savedNotice,
    setSavedNotice,
    persist,
  } = useWritingStyleSave({ scope: props.scope, projectId: props.projectId })
  const currentOverride = override ?? style?.project.override ?? false
  const storedPrompt = isProject
    ? (style?.project.prompt ?? '')
    : (style?.global.prompt ?? '')
  const value = draft ?? storedPrompt
  const dirty =
    draft !== null && draft !== storedPrompt
      ? true
      : isProject && override !== null && override !== (style?.project.override ?? false)

  const toggleOverride = (checked: boolean) => {
    setSavedNotice(false)
    if (checked) {
      setOverride(true)
      // Pre-fill with the global style on first override so the user can tweak it.
      if (!storedPrompt.trim() && style?.global.prompt) {
        setDraft(style.global.prompt)
      }
      return
    }
    void persist({ prompt: storedPrompt, override: false })
  }

  if (isLoading && !style) return <WritingStyleSkeleton project={isProject} />

  return (
    <div className='flex flex-col gap-4'>
      <StudioError error={saveError ?? error} />
      <Card size='sm'>
        <CardHeader>
          <div className='flex flex-wrap items-center justify-between gap-3'>
            <div className='flex flex-col gap-1'>
              <CardTitle>Writing style</CardTitle>
              <CardDescription className='text-pretty'>
                {isProject
                  ? currentOverride
                    ? 'This project uses its own writing style instead of the global default.'
                    : 'This project uses your global writing style from Agent Center settings.'
                  : 'Default voice, tone, and formatting instructions shared across every project.'}
              </CardDescription>
            </div>
            {isProject ? (
              <label className='flex items-center gap-2 text-xs font-medium text-foreground'>
                <Switch
                  aria-label='Override global writing style'
                  checked={currentOverride}
                  disabled={busy}
                  onCheckedChange={toggleOverride}
                />
                Override for this project
              </label>
            ) : null}
          </div>
        </CardHeader>
        <CardContent className='flex flex-col gap-3'>
          {isProject && !currentOverride ? (
            <InheritedWritingStyle prompt={style?.global.prompt ?? ''} />
          ) : (
            <Textarea
              aria-label={isProject ? 'Project writing style' : 'Global writing style'}
              placeholder={PLACEHOLDER}
              value={value}
              disabled={busy}
              rows={8}
              className='min-h-48 resize-y text-sm leading-relaxed'
              onChange={(event) => {
                setDraft(event.target.value)
                setSavedNotice(false)
              }}
            />
          )}
        </CardContent>
        <CardFooter className='flex flex-wrap items-center justify-between gap-2'>
          {isProject && !currentOverride ? (
            <Button
              type='button'
              variant='outline'
              size='sm'
              onClick={() => {
                window.location.hash = withAgentCenterParams(
                  '#/settings/content-studio/writing-style',
                )
              }}
            >
              Edit global writing style
              <ExternalLinkIcon data-icon='inline-end' />
            </Button>
          ) : (
            <>
              <div className='flex items-center gap-2'>
                <Button
                  type='button'
                  size='sm'
                  disabled={busy || !dirty}
                  onClick={() =>
                    void persist({
                      prompt: value,
                      ...(isProject ? { override: true } : {}),
                    })
                  }
                >
                  {busy ? 'Saving…' : 'Save'}
                </Button>
                {isProject && (
                  <Button
                    type='button'
                    size='sm'
                    variant='ghost'
                    disabled={busy}
                    onClick={() => void persist({ prompt: '', override: false })}
                  >
                    <RotateCcwIcon data-icon='inline-start' />
                    Use global style
                  </Button>
                )}
              </div>
              {savedNotice ? (
                <span role='status' className='text-xs text-muted-foreground'>
                  Saved
                </span>
              ) : null}
            </>
          )}
        </CardFooter>
      </Card>
    </div>
  )
}
