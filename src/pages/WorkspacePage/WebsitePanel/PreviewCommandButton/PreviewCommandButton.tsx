import { useState } from 'react'
import { ChevronDownIcon, PlayIcon, RotateCwIcon } from 'lucide-react'
import { Button } from '../../../../components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '../../../../components/ui/dropdown-menu'
import type { PreviewScriptOption } from '../../../../components/PreviewScriptPicker/PreviewScriptPicker'

export function PreviewCommandButton(props: {
  scripts: PreviewScriptOption[]
  current: string
  command: string
  mode: 'run' | 'restart'
  onRun: () => void
  onRunScript: (script: string) => Promise<void>
}) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const selectScript = async (propsForScript: { script: string }) => {
    setSaving(true)
    setError(null)
    try {
      await props.onRunScript(propsForScript.script)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setSaving(false)
    }
  }
  const customCommand = props.current === '__preview__' && props.command
  const isRun = props.mode === 'run'
  const Icon = isRun ? PlayIcon : RotateCwIcon
  const variant = isRun ? 'default' : 'outline'
  return (
    <div className='flex flex-col items-end gap-1.5'>
      <div className='flex items-center'>
        <Button
          variant={variant}
          size='sm'
          className={props.scripts.length > 0 ? 'rounded-r-none' : undefined}
          title={props.command || undefined}
          disabled={saving}
          onClick={() => {
            setError(null)
            props.onRun()
          }}
        >
          <Icon data-icon='inline-start' />
          {saving ? 'Saving…' : isRun ? 'Run dev command' : 'Restart'}
        </Button>
        {props.scripts.length > 0 ? (
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <Button
                variant={variant}
                size='icon-sm'
                className='rounded-l-none border-l-0'
                aria-label='Choose dev command'
                title='Choose dev command'
                disabled={saving}
              >
                <ChevronDownIcon />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align='end' className='max-h-80 w-72 overflow-y-auto'>
              <DropdownMenuLabel>Run and set as default</DropdownMenuLabel>
              <DropdownMenuRadioGroup
                value={customCommand ? 'custom' : `npm:${props.current}`}
              >
                {customCommand ? (
                  <DropdownMenuRadioItem
                    value='custom'
                    title={props.command}
                    onSelect={props.onRun}
                  >
                    <span className='flex min-w-0 flex-col'>
                      <span>Custom command</span>
                      <span className='truncate font-mono text-xs text-muted-foreground'>
                        {props.command}
                      </span>
                    </span>
                  </DropdownMenuRadioItem>
                ) : null}
                {props.scripts.map((script) => (
                  <DropdownMenuRadioItem
                    key={script.name}
                    value={`npm:${script.name}`}
                    title={script.command}
                    onSelect={() => void selectScript({ script: script.name })}
                  >
                    <span className='flex min-w-0 flex-col'>
                      <span className='truncate'>npm run {script.name}</span>
                      <span className='truncate font-mono text-xs text-muted-foreground'>
                        {script.command}
                      </span>
                    </span>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
      {error ? (
        <p role='alert' className='text-xs text-pretty text-destructive'>
          {error}
        </p>
      ) : null}
    </div>
  )
}
