import { useEffect, useState, type RefObject } from 'react'
import {
  AlignLeftIcon,
  ListTreeIcon,
  SearchIcon,
  SparklesIcon,
  WandIcon,
  WrapTextIcon,
} from 'lucide-react'
import { openSearchPanel } from '@codemirror/search'
import type { EditorView } from '@codemirror/view'

import { Button } from '../ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import { apiPost } from '../../utils/api'
import { readFileEditSettings, writeFileEditSettings, type FileEditSettings } from './fileEditSettings'

type DocumentSymbol = {
  name: string
  kind: string
  line: number
  children: DocumentSymbol[]
}

function flattenSymbols(
  symbols: DocumentSymbol[],
  trail: string[] = [],
): { label: string; line: number }[] {
  return symbols.flatMap((symbol) => {
    const path = [...trail, symbol.name]
    return [
      { label: path.join(' › '), line: symbol.line },
      ...flattenSymbols(symbol.children, path),
    ]
  })
}

export function FileEditToolbar(props: {
  path: string
  viewRef: RefObject<EditorView | null>
  tsEnabled: boolean
  onSettingsChange: (settings: FileEditSettings) => void
  onRevealLine: (line: number) => void
  onFormat: () => void
  onOrganizeImports: () => void
}) {
  const [settings, setSettings] = useState<FileEditSettings>(() => readFileEditSettings())
  const [symbols, setSymbols] = useState<{ label: string; line: number }[]>([])

  useEffect(() => {
    if (!props.tsEnabled || !props.viewRef.current) {
      setSymbols([])
      return
    }
    const text = props.viewRef.current.state.sliceDoc()
    void apiPost<DocumentSymbol[]>({
      path: '/api/project/file-symbols',
      body: { path: props.path, text },
    }).then((result) => setSymbols(flattenSymbols(result ?? [])))
  }, [props.path, props.tsEnabled, props.viewRef])

  const patchSettings = (patch: Partial<FileEditSettings>): void => {
    const next = writeFileEditSettings(patch)
    setSettings(next)
    props.onSettingsChange(next)
  }

  return (
    <div className='flex shrink-0 items-center gap-1 border-b border-border px-2 py-1'>
      <Button
        type='button'
        size='icon-xs'
        variant='ghost'
        aria-label='Find in file'
        title='Find (Cmd+F)'
        onClick={() => {
          const view = props.viewRef.current
          if (view) openSearchPanel(view)
        }}
      >
        <SearchIcon className='size-3.5' />
      </Button>
      <Button
        type='button'
        size='icon-xs'
        variant='ghost'
        aria-label='Format document'
        title='Format document (Cmd+Shift+F)'
        onClick={props.onFormat}
      >
        <WandIcon className='size-3.5' />
      </Button>
      {props.tsEnabled ? (
        <Button
          type='button'
          size='icon-xs'
          variant='ghost'
          aria-label='Organize imports'
          title='Organize imports (Cmd+Shift+O)'
          onClick={props.onOrganizeImports}
        >
          <SparklesIcon className='size-3.5' />
        </Button>
      ) : null}
      {symbols.length ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type='button'
              size='icon-xs'
              variant='ghost'
              aria-label='Go to symbol'
              title='Go to symbol'
            >
              <ListTreeIcon className='size-3.5' />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align='start' className='max-h-72 w-72 overflow-y-auto'>
            <DropdownMenuItem disabled className='text-xs font-medium'>
              Symbols
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {symbols.map((symbol) => (
              <DropdownMenuItem
                key={`${symbol.line}-${symbol.label}`}
                onSelect={() => props.onRevealLine(symbol.line)}
              >
                <span className='truncate font-mono text-xs'>{symbol.label}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type='button' size='icon-xs' variant='ghost' aria-label='Editor settings'>
            <AlignLeftIcon className='size-3.5' />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align='end' className='w-52'>
          <DropdownMenuItem disabled className='text-xs font-medium'>
            Editor
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => patchSettings({ lineWrap: !settings.lineWrap })}>
            <WrapTextIcon className='size-3.5' data-icon='inline-start' />
            {settings.lineWrap ? 'Disable line wrap' : 'Enable line wrap'}
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() =>
              patchSettings({ rulerColumn: settings.rulerColumn === null ? 80 : null })
            }
          >
            {settings.rulerColumn === null ? 'Show 80-column ruler' : 'Hide ruler'}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => patchSettings({ tabSize: settings.tabSize === 2 ? 4 : 2 })}>
            Tab size: {settings.tabSize} (click to toggle 2/4)
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => patchSettings({ autoSave: !settings.autoSave })}>
            Auto-save: {settings.autoSave ? 'On' : 'Off'}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}