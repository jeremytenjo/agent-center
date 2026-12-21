import { ChevronDownIcon, PlayIcon, RotateCwIcon } from 'lucide-react'
import { Button } from '../../../../components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '../../../../components/ui/dropdown-menu'
import type { PreviewScriptOption } from '../../../../components/PreviewScriptPicker/PreviewScriptPicker'

/**
 * Restarts the preview's dev command. The menu runs another package.json
 * script in its place: the preview terminal stops the current command first.
 */
export function RestartPreviewButton(props: {
  /** Scripts the menu offers; empty hides the menu. */
  scripts: PreviewScriptOption[]
  /** The script running now, left out of the menu. */
  current: string
  onRestart: () => void
  onRunScript: (script: string) => void
}) {
  const others = props.scripts.filter((script) => script.name !== props.current)
  return (
    <div className='flex items-center'>
      <Button
        variant='outline'
        size='sm'
        className={others.length > 0 ? 'rounded-r-none' : undefined}
        onClick={props.onRestart}
      >
        <RotateCwIcon data-icon='inline-start' />
        Restart
      </Button>
      {others.length > 0 ? (
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button
              variant='outline'
              size='icon-sm'
              className='rounded-l-none border-l-0'
              aria-label='Run a different command'
              title='Run a different command'
            >
              <ChevronDownIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align='end' className='max-h-80 w-72 overflow-y-auto'>
            <DropdownMenuLabel className='text-xs text-muted-foreground'>
              Stop the current command and run
            </DropdownMenuLabel>
            {others.map((script) => (
              <DropdownMenuItem
                key={script.name}
                title={script.command}
                onSelect={() => props.onRunScript(script.name)}
              >
                <PlayIcon />
                <span className='flex min-w-0 flex-col'>
                  <span className='truncate'>npm run {script.name}</span>
                  <span className='truncate font-mono text-xs text-muted-foreground'>
                    {script.command}
                  </span>
                </span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </div>
  )
}
