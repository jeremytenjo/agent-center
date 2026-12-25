import { useState } from 'react'
import { PlayIcon } from 'lucide-react'

import { Button } from '../../../../components/ui/button'
import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../../components/ui/select'
import { savePreviewScript } from '../../lib/savePreviewScript/savePreviewScript'
import { suggestPreviewScript } from './utils/suggestPreviewScript/suggestPreviewScript'

export type PreviewScriptOption = { name: string; command: string }

/**
 * Chooses the package.json script that starts the preview, right where the
 * preview reports it is missing. It saves `preview.npmScript` through the same
 * config endpoint as Project settings, then hands control back to start it.
 */
export function PreviewScriptPicker(props: {
  scripts: PreviewScriptOption[]
  /** The configured script, when it is set but no longer in package.json. */
  current: string | null
  onSaved: (script: string) => void
}) {
  const [script, setScript] = useState(
    () =>
      suggestPreviewScript({
        scripts: props.scripts.map((option) => option.name),
        current: props.current,
      }).script ?? '',
  )
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const save = async (): Promise<void> => {
    if (!script) return
    setSaving(true)
    setError(null)
    try {
      await savePreviewScript({ script })
      props.onSaved(script)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className='flex flex-col items-end gap-1.5'>
      <div className='flex flex-wrap items-center justify-end gap-2'>
        <Select value={script} onValueChange={setScript} disabled={saving}>
          <SelectTrigger size='sm' aria-label='Dev command' className='max-w-56'>
            <SelectValue placeholder='Choose a script' />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {props.scripts.map((option) => (
                <SelectItem key={option.name} value={option.name}>
                  <span className='font-mono'>{option.name}</span>
                  <span className='truncate text-muted-foreground'>{option.command}</span>
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        <Button size='sm' disabled={!script || saving} onClick={() => void save()}>
          <PlayIcon data-icon='inline-start' />
          {saving ? 'Saving…' : 'Save and start'}
        </Button>
      </div>
      {error ? <ErrorMessage size='sm' message={error} /> : null}
    </div>
  )
}
