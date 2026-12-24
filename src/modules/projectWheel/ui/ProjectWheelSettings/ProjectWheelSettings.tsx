import { useEffect, useState, type KeyboardEvent } from 'react'

import { Button } from '../../../../components/ui/button'
import { Skeleton } from '../../../../components/ui/skeleton'
import { Switch } from '../../../../components/ui/switch'
import { Section } from '../../../../components/ui/Ui'
import {
  acceleratorFromKeyEvent,
  acceleratorLabels,
} from '../../core/shortcutAccelerator/shortcutAccelerator'
import {
  DEFAULT_PROJECT_WHEEL_SETTINGS,
  projectWheelStatusSchema,
  type ProjectWheelSettings as Settings,
  type ProjectWheelStatus,
} from '../../core/projectWheelSettings/projectWheelSettings'
import { desktopBridge } from '../../../../utils/host/host/host'

function ProjectWheelSkeleton() {
  return (
    <Section title='Project Wheel' action={<Skeleton className='h-5 w-9 rounded-full' />}>
      <div
        role='status'
        aria-label='Loading Project Wheel settings'
        className='flex flex-col gap-4 text-sm'
      >
        <div className='flex max-w-xl flex-col gap-1.5'>
          <Skeleton className='h-4 w-full' />
          <Skeleton className='h-4 w-5/6' />
        </div>
        <div className='flex flex-wrap items-center gap-3'>
          <Skeleton className='h-4 w-16' />
          <div className='flex items-center gap-1'>
            <Skeleton className='h-6 w-7 rounded-md' />
            <Skeleton className='h-6 w-7 rounded-md' />
          </div>
          <Skeleton className='h-8 w-32 rounded-md' />
        </div>
        <div className='flex items-start justify-between gap-4 border-t pt-4'>
          <div className='flex flex-1 flex-col gap-1.5'>
            <Skeleton className='h-4 w-24' />
            <Skeleton className='h-4 w-full max-w-xl' />
            <Skeleton className='h-4 w-3/4 max-w-md' />
          </div>
          <Skeleton className='h-5 w-9 shrink-0 rounded-full' />
        </div>
      </div>
    </Section>
  )
}

function OpenAtLoginRow(props: {
  checked: boolean
  disabled: boolean
  onChange: (openAtLogin: boolean) => void
}) {
  return (
    <div className='flex items-start justify-between gap-4 border-t pt-4'>
      <div className='flex flex-col gap-1'>
        <span>Open at login</span>
        <span className='max-w-xl text-pretty text-muted-foreground'>
          Start Agent Center in the menu bar when you log in, so the wheel works before
          you open a window. ⌘Q closes the windows and keeps Agent Center in the menu bar;
          quit it from the menu bar menu.
        </span>
      </div>
      <Switch
        aria-label='Open at login'
        checked={props.checked}
        disabled={props.disabled}
        onCheckedChange={props.onChange}
      />
    </div>
  )
}

/**
 * Turns the Project Wheel on or off and records its global shortcut. Saving
 * registers the shortcut right away and reports when another app holds it.
 */
export function ProjectWheelSettings() {
  const bridge = desktopBridge()
  const [status, setStatus] = useState<ProjectWheelStatus | null>(null)
  const [recording, setRecording] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void bridge
      ?.projectWheelSettings?.()
      .then((value) => setStatus(projectWheelStatusSchema.parse(value)))
      .catch((reason: unknown) =>
        setError(reason instanceof Error ? reason.message : String(reason)),
      )
  }, [bridge])

  const save = async (settings: Settings): Promise<void> => {
    setSaving(true)
    setError(null)
    try {
      setStatus(
        projectWheelStatusSchema.parse(
          await bridge?.saveProjectWheelSettings?.(settings),
        ),
      )
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setSaving(false)
    }
  }

  const record = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (!recording || !status) return
    event.preventDefault()
    event.stopPropagation()
    if (event.key === 'Escape' && !event.metaKey && !event.ctrlKey && !event.altKey) {
      setRecording(false)
      return
    }
    const recorded = acceleratorFromKeyEvent(event)
    if (recorded.error) setError(recorded.error)
    if (!recorded.accelerator) return
    setRecording(false)
    void save({ ...status.settings, shortcut: recorded.accelerator })
  }

  if (!bridge?.projectWheelSettings) return null
  if (!status && !error) return <ProjectWheelSkeleton />

  const { labels } = acceleratorLabels({
    accelerator: status?.settings.shortcut ?? DEFAULT_PROJECT_WHEEL_SETTINGS.shortcut,
    isMac: bridge.isMac,
  })
  return (
    <Section
      title='Project Wheel'
      action={
        status ? (
          <Switch
            aria-label='Project Wheel'
            checked={status.settings.enabled}
            disabled={saving}
            onCheckedChange={(enabled) => void save({ ...status.settings, enabled })}
          />
        ) : null
      }
    >
      <div className='flex flex-col gap-4 text-sm'>
        <p className='max-w-xl text-pretty text-muted-foreground'>
          Hold the shortcut in any app to show your projects in a wheel. Hovering
          highlights a project; click it to switch to its window, on whichever Space it
          is. Letting go of the shortcut closes the wheel.
        </p>
        {status ? (
          <div className='flex flex-wrap items-center gap-3'>
            <span className='text-muted-foreground'>Shortcut</span>
            <span className='flex items-center gap-1' aria-label={labels.join(' ')}>
              {labels.map((label) => (
                <kbd
                  key={label}
                  className='rounded-md border bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground'
                >
                  {label}
                </kbd>
              ))}
            </span>
            <Button
              variant='outline'
              size='sm'
              disabled={saving || !status.settings.enabled}
              onClick={() => {
                setError(null)
                setRecording((current) => !current)
              }}
              onKeyDown={record}
              onBlur={() => setRecording(false)}
            >
              {recording ? 'Press the new shortcut…' : 'Change shortcut'}
            </Button>
            {status.settings.shortcut !== DEFAULT_PROJECT_WHEEL_SETTINGS.shortcut ? (
              <Button
                variant='ghost'
                size='sm'
                disabled={saving}
                onClick={() =>
                  void save({
                    ...status.settings,
                    shortcut: DEFAULT_PROJECT_WHEEL_SETTINGS.shortcut,
                  })
                }
              >
                Reset
              </Button>
            ) : null}
          </div>
        ) : null}
        {status?.login.supported ? (
          <OpenAtLoginRow
            checked={status.settings.openAtLogin}
            disabled={saving}
            onChange={(openAtLogin) => void save({ ...status.settings, openAtLogin })}
          />
        ) : null}
        {status?.login.error ? (
          <p role='alert' className='text-pretty text-destructive'>
            {status.login.error}
          </p>
        ) : null}
        {status?.error ? (
          <p role='alert' className='text-pretty text-destructive'>
            {status.error}
          </p>
        ) : null}
        {error ? (
          <p role='alert' className='text-pretty text-destructive'>
            {error}
          </p>
        ) : null}
      </div>
    </Section>
  )
}
