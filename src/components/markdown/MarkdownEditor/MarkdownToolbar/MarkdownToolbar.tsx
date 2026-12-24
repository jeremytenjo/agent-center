import { useState } from 'react'
import { useEditorState, type Editor } from '@tiptap/react'
import { Button } from '../../../ui/button'
import { Input } from '../../../ui/input'
import { Separator } from '../../../ui/separator'
import { toolbarGroups, type ToolProps } from './utils/toolbarGroups/toolbarGroups'

export function MarkdownToolbar(props: {
  editor: Editor
  disabled: boolean
  accept: string
  onPickImages?: () => void
}) {
  const [linkOpen, setLinkOpen] = useState(false)
  const [linkUrl, setLinkUrl] = useState('')
  const state = useEditorState({
    editor: props.editor,
    selector: ({ editor }) => ({
      bold: editor.isActive('bold'),
      italic: editor.isActive('italic'),
      strike: editor.isActive('strike'),
      code: editor.isActive('code'),
      h1: editor.isActive('heading', { level: 1 }),
      h2: editor.isActive('heading', { level: 2 }),
      h3: editor.isActive('heading', { level: 3 }),
      bulletList: editor.isActive('bulletList'),
      orderedList: editor.isActive('orderedList'),
      taskList: editor.isActive('taskList'),
      blockquote: editor.isActive('blockquote'),
      codeBlock: editor.isActive('codeBlock'),
      link: editor.isActive('link'),
      table: editor.isActive('table'),
      canUndo: editor.can().undo(),
      canRedo: editor.can().redo(),
    }),
  })
  const chain = () => props.editor.chain().focus()

  const applyLink = () => {
    const href = linkUrl.trim()
    if (href) chain().extendMarkRange('link').setLink({ href }).run()
    else chain().extendMarkRange('link').unsetLink().run()
    setLinkOpen(false)
    setLinkUrl('')
  }

  const groups = toolbarGroups({
    editor: props.editor,
    state,
    chain,
    linkOpen,
    accept: props.accept,
    onPickImages: props.onPickImages,
    onToggleLink: () => {
      setLinkUrl(props.editor.getAttributes('link').href ?? '')
      setLinkOpen((open) => !open)
    },
  })

  return (
    <div className='flex flex-col border-b'>
      <div
        role='toolbar'
        aria-label='Formatting'
        className='flex flex-wrap items-center gap-0.5 px-1.5 py-1'
      >
        {groups.map((group, index) => (
          <div key={group[0]!.label} className='flex items-center gap-0.5'>
            {index > 0 && <Separator orientation='vertical' className='mx-0.5 h-4' />}
            {group.map((item) => (
              <ToolButton
                key={item.label}
                {...item}
                disabled={props.disabled || item.disabled}
              />
            ))}
          </div>
        ))}
      </div>
      {linkOpen && (
        <form
          className='flex items-center gap-2 px-2 pb-2'
          onSubmit={(event) => {
            event.preventDefault()
            applyLink()
          }}
        >
          <Input
            autoFocus
            type='url'
            aria-label='Link URL'
            placeholder='https://example.com (leave empty to remove)'
            value={linkUrl}
            onChange={(event) => setLinkUrl(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setLinkOpen(false)
            }}
            className='h-7 text-xs'
          />
          <Button type='submit' size='sm' variant='secondary'>
            Apply
          </Button>
        </form>
      )}
    </div>
  )
}

function ToolButton(props: ToolProps) {
  return (
    <Button
      type='button'
      size='icon-sm'
      variant={props.active ? 'secondary' : 'ghost'}
      aria-label={props.label}
      title={props.label}
      aria-pressed={props.active}
      disabled={props.disabled}
      // Keep the editor selection while clicking a tool.
      onMouseDown={(event) => event.preventDefault()}
      onClick={props.onClick}
    >
      <props.icon aria-hidden='true' className='size-3.5' />
    </Button>
  )
}
