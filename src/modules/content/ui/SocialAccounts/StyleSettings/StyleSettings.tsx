import useSWR from 'swr'
import { ExternalLinkIcon } from 'lucide-react'

import { Button } from '../../../../../components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '../../../../../components/ui/card'
import { Switch } from '../../../../../components/ui/switch'
import { Textarea } from '../../../../../components/ui/textarea'
import { withAgentCenterParams } from '../../../../../utils/navigation/agentFeatureUrl/agentFeatureUrl'
import type { StyleState } from '../../../core/styleSettings/styleSettings'
import { StudioError } from '../../ContentStudio/StudioControls'
import { writingApi } from '../../ContentStudio/studioApi'
import {
  InheritedStyle,
  StyleSaveActions,
  StyleSettingsSkeleton,
} from './StyleSettingsParts'
import type { StyleSettingsKind } from './styleSettingsKinds'
import { useStyleSave } from './useStyleSave'

/**
 * One editable Content Studio style prompt, such as the writing or video style.
 * - `scope="global"`: edits the style shared across all projects.
 * - `scope="project"`: inherits the global style by default, with a toggle to
 *   override it for this project only.
 */
export function StyleSettings(props: {
  kind: StyleSettingsKind
  scope: 'global' | 'project'
  projectId?: string
  active?: boolean
}) {
  const { kind } = props
  const active = props.active ?? true
  const { data, error, isLoading } = useSWR<{ style: StyleState }>(
    active ? ['studio-style', kind.noun, props.scope, props.projectId ?? 'global'] : null,
    () =>
      writingApi({
        projectId: props.projectId,
        body: { operation: kind.operations.get },
      }),
  )
  const style = data?.style
  const isProject = props.scope === 'project'
  const save = useStyleSave({
    operation: kind.operations.save,
    noun: kind.noun,
    scope: props.scope,
    projectId: props.projectId,
  })
  const { draft, setDraft, override, setOverride, busy, setSavedNotice, persist } = save
  const globalPrompt = style?.global.prompt ?? ''
  const inheritedPrompt = globalPrompt.trim() ? globalPrompt : (kind.defaultPrompt ?? '')
  const currentOverride = override ?? style?.project.override ?? false
  const storedPrompt = isProject ? (style?.project.prompt ?? '') : globalPrompt
  // A style with a built-in default shows it until the person saves their own.
  const shownPrompt = !isProject && !storedPrompt.trim() ? inheritedPrompt : storedPrompt
  const value = draft ?? shownPrompt
  const dirty =
    draft !== null && draft !== storedPrompt
      ? true
      : isProject && override !== null && override !== (style?.project.override ?? false)

  const toggleOverride = (checked: boolean) => {
    setSavedNotice(false)
    if (checked) {
      setOverride(true)
      // Pre-fill with the inherited style on first override so the person can tweak it.
      if (!storedPrompt.trim() && inheritedPrompt) setDraft(inheritedPrompt)
      return
    }
    void persist({ prompt: storedPrompt, override: false })
  }

  if (isLoading && !style)
    return <StyleSettingsSkeleton noun={kind.noun} project={isProject} />

  return (
    <div className='flex flex-col gap-4'>
      <StudioError error={save.saveError ?? error} />
      <Card size='sm'>
        <CardHeader>
          <div className='flex flex-wrap items-center justify-between gap-3'>
            <div className='flex flex-col gap-1'>
              <CardTitle>{kind.title}</CardTitle>
              <CardDescription className='text-pretty'>
                {isProject
                  ? currentOverride
                    ? `This project uses its own ${kind.noun} instead of the global default.`
                    : `This project uses your global ${kind.noun} from Agent Center settings.`
                  : kind.globalDescription}
              </CardDescription>
            </div>
            {isProject ? (
              <label className='flex items-center gap-2 text-xs font-medium text-foreground'>
                <Switch
                  aria-label={`Override global ${kind.noun}`}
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
            <InheritedStyle
              noun={kind.noun}
              prompt={inheritedPrompt}
              isDefault={!globalPrompt.trim()}
            />
          ) : (
            <Textarea
              aria-label={`${isProject ? 'Project' : 'Global'} ${kind.noun}`}
              placeholder={kind.placeholder}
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
                window.location.hash = withAgentCenterParams(kind.globalRoute)
              }}
            >
              Edit global {kind.noun}
              <ExternalLinkIcon data-icon='inline-end' />
            </Button>
          ) : (
            <StyleSaveActions
              busy={busy}
              dirty={dirty}
              savedNotice={save.savedNotice}
              onSave={() =>
                void persist({ prompt: value, ...(isProject ? { override: true } : {}) })
              }
              reset={
                isProject
                  ? {
                      label: 'Use global style',
                      run: () => void persist({ prompt: '', override: false }),
                    }
                  : kind.defaultPrompt && storedPrompt.trim()
                    ? {
                        label: 'Reset to default',
                        run: () => void persist({ prompt: '' }),
                      }
                    : undefined
              }
            />
          )}
        </CardFooter>
      </Card>
    </div>
  )
}
