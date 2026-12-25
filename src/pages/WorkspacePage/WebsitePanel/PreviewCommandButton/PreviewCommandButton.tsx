import { useState } from 'react'
import { PlayIcon, RotateCwIcon } from 'lucide-react'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '../../../../components/ui/command'
import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import { SplitButton } from '../../../../components/ui/split-button'
import type { PreviewScriptOption } from '../../../../modules/workspace/ui/PreviewScriptPicker/PreviewScriptPicker'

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
  return (
    <div className='flex flex-col items-end gap-1.5'>
      <SplitButton
        variant={isRun ? 'default' : 'outline'}
        size='sm'
        title={props.command || undefined}
        disabled={saving}
        onClick={() => {
          setError(null)
          props.onRun()
        }}
        menuLabel='Choose dev command'
        menuClassName='w-72'
        menu={
          props.scripts.length > 0
            ? (close) => (
                <Command>
                  <CommandInput
                    placeholder='Filter commands…'
                    aria-label='Filter commands'
                  />
                  <CommandList className='max-h-80'>
                    <CommandEmpty>No matching commands</CommandEmpty>
                    <CommandGroup heading='Run and set as default'>
                      {customCommand ? (
                        <CommandItem
                          value={`custom ${props.command}`}
                          title={props.command}
                          aria-checked
                          data-checked
                          onSelect={() => {
                            close()
                            props.onRun()
                          }}
                        >
                          <span className='flex min-w-0 flex-col'>
                            <span>Custom command</span>
                            <span className='truncate font-mono text-xs text-muted-foreground'>
                              {props.command}
                            </span>
                          </span>
                        </CommandItem>
                      ) : null}
                      {props.scripts.map((script) => {
                        const checked = !customCommand && props.current === script.name
                        return (
                          <CommandItem
                            key={script.name}
                            value={`npm run ${script.name} ${script.command}`}
                            title={script.command}
                            aria-checked={checked}
                            data-checked={checked}
                            onSelect={() => {
                              close()
                              void selectScript({ script: script.name })
                            }}
                          >
                            <span className='flex min-w-0 flex-col'>
                              <span className='truncate'>npm run {script.name}</span>
                              <span className='truncate font-mono text-xs text-muted-foreground'>
                                {script.command}
                              </span>
                            </span>
                          </CommandItem>
                        )
                      })}
                    </CommandGroup>
                  </CommandList>
                </Command>
              )
            : undefined
        }
      >
        <Icon data-icon='inline-start' />
        {saving ? 'Saving…' : isRun ? 'Run dev command' : 'Restart'}
      </SplitButton>
      {error ? <ErrorMessage size='sm' message={error} /> : null}
    </div>
  )
}
