import { useEffect, useMemo, useRef, useState } from 'react'
import type { Editor, Range } from '@tiptap/core'
import {
  BarChart3Icon,
  FilePlusIcon,
  FileTextIcon,
  MessageSquareIcon,
  Trash2Icon,
} from 'lucide-react'

import { Alert, AlertDescription } from '../../../../components/ui/alert'
import { Badge } from '../../../../components/ui/badge'
import { Button } from '../../../../components/ui/button'
import { Skeleton } from '../../../../components/ui/skeleton'
import { MarkdownEditor } from '../../../../components/MarkdownEditor/MarkdownEditor'
import type { SlashCommand } from '../../../../components/MarkdownEditor/utils/slashCommands/slashCommands'
import { useApiResource } from '../../../../hooks/useApiResource'
import { apiUrl } from '../../../../utils/api'
import type { HqChartSpec } from '../../../../schemas/hq.schema'
import { HqChartBlock } from '../HqChart/HqChart'
import { HqPagePicker, type HqPickerItem } from '../HqPagePicker/HqPagePicker'
import {
  HQ_EVENTS,
  hqPagePath,
  saveHqPage,
  uploadHqImage,
  type HqPageResponse,
} from '../utils/hqApi/hqApi'
import {
  hqMediaPath,
  hqPageHref,
  hqPageIdFromHref,
} from '../utils/hqPageLinks/hqPageLinks'

type SaveStatus = 'saved' | 'pending' | 'saving' | 'error' | 'conflict'
type Draft = { title: string; body: string }

const SAVE_DELAY_MS = 600
const fencedBlocks = { 'hq-chart': HqChartBlock }

/**
 * One HQ page: its title and body, saved as you type. Links to other pages
 * open them, `/` offers page links and charts, and the page can be asked about.
 */
export function HqPageView(props: {
  pageId: string
  directory: string
  pages: HqPickerItem[]
  charts: HqChartSpec[]
  onOpenPage: (id: string) => void
  onAddSubpage: (parentId: string) => void
  onDelete: (id: string) => void
  onAsk: (props: { pageId: string; pageTitle: string }) => void
}) {
  const { data, error, refresh } = useApiResource<HqPageResponse>({
    path: hqPagePath(props.pageId),
    events: HQ_EVENTS,
    pollMs: 5 * 60_000,
  })
  const [draft, setDraft] = useState<Draft | null>(null)
  const [status, setStatus] = useState<SaveStatus>('saved')
  const [message, setMessage] = useState<string | null>(null)
  const [picker, setPicker] = useState<'page' | 'chart' | null>(null)
  const pickRange = useRef<{ editor: Editor; range: Range } | null>(null)
  const revision = useRef<string | undefined>(undefined)
  const latest = useRef<Draft | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const saving = useRef<Promise<void> | null>(null)
  // The editor rewrites Markdown it loads (spacing, list markers). Only a
  // change after the person focused the page is an edit worth saving.
  const touched = useRef(false)

  // Adopt a newer server copy when nothing local is waiting to be saved.
  useEffect(() => {
    if (!data || data.page.id !== props.pageId) return
    if (latest.current || saving.current) return
    if (draft && data.page.revision === revision.current) return
    revision.current = data.page.revision
    setDraft({ title: data.page.title, body: data.page.body })
    // draft is read only to tell the first load apart.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, props.pageId])

  const flush = (): void => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    if (saving.current || !latest.current) return
    const next = latest.current
    latest.current = null
    setStatus('saving')
    saving.current = saveHqPage({
      id: props.pageId,
      title: next.title.trim() || 'Untitled',
      body: next.body,
      revision: revision.current,
    })
      .then((result) => {
        revision.current = result.page.revision
        setStatus(latest.current ? 'pending' : 'saved')
      })
      .catch((reason: unknown) => {
        const text = reason instanceof Error ? reason.message : String(reason)
        if (/changed since you opened/i.test(text)) {
          setStatus('conflict')
          return
        }
        latest.current ??= next
        setStatus('error')
      })
      .finally(() => {
        saving.current = null
        if (latest.current && !timer.current)
          timer.current = setTimeout(flush, SAVE_DELAY_MS)
      })
  }

  // Save what is pending when the view closes. The panel keys this view by
  // page id, so one view only ever saves its own page.
  useEffect(() => {
    const onUnload = (): void => flush()
    window.addEventListener('beforeunload', onUnload)
    return () => {
      window.removeEventListener('beforeunload', onUnload)
      flush()
    }
    // flush only reads refs and the fixed page id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const edit = (next: Draft): void => {
    if (!touched.current) return
    setDraft(next)
    latest.current = next
    setStatus('pending')
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(flush, SAVE_DELAY_MS)
  }

  const slashCommands = useMemo<SlashCommand[]>(
    () => [
      {
        id: 'page-link',
        label: 'Link to page',
        description: 'Link another HQ page',
        icon: FileTextIcon,
        keywords: ['page', 'link', 'mention'],
        run: (input) => {
          pickRange.current = input
          setPicker('page')
        },
      },
      {
        id: 'chart',
        label: 'Chart',
        description: 'Embed a live analytics chart',
        icon: BarChart3Icon,
        keywords: ['analytics', 'posthog', 'graph'],
        run: (input) => {
          pickRange.current = input
          setPicker('chart')
        },
      },
    ],
    [],
  )

  const pickerItems =
    picker === 'chart'
      ? props.charts.map((chart) => ({
          id: chart.id,
          label: chart.title,
          hint: chart.id,
        }))
      : props.pages.filter((item) => item.id !== props.pageId)

  const insertPick = (item: HqPickerItem): void => {
    const target = pickRange.current
    setPicker(null)
    if (!target) return
    const chain = target.editor.chain().focus().deleteRange(target.range)
    if (picker === 'chart')
      chain
        .insertContent({
          type: 'codeBlock',
          attrs: { language: 'hq-chart' },
          content: [{ type: 'text', text: item.id }],
        })
        .run()
    else
      chain
        .insertContent({
          type: 'text',
          text: item.label,
          marks: [
            {
              type: 'link',
              attrs: { href: hqPageHref({ from: props.pageId, to: item.id }).href },
            },
          ],
        })
        .insertContent(' ')
        .run()
    pickRange.current = null
  }

  if (error && !draft)
    return (
      <Alert variant='destructive' className='m-4'>
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    )
  if (!draft || !data) return <Skeleton className='m-4 h-40' aria-label='Loading page' />

  const page = data.page
  return (
    <div className='flex h-full min-h-0 flex-col gap-3 p-4'>
      <div className='flex items-start gap-2'>
        <div className='flex min-w-0 flex-1 flex-col gap-1'>
          <input
            aria-label='Page title'
            value={draft.title}
            placeholder='Untitled'
            onFocus={() => {
              touched.current = true
            }}
            onChange={(event) => edit({ ...draft, title: event.target.value })}
            onBlur={flush}
            className='w-full bg-transparent text-2xl font-semibold text-balance outline-none placeholder:text-muted-foreground'
          />
          <div className='flex flex-wrap items-center gap-2 text-xs text-muted-foreground'>
            {page.kind && <Badge variant='secondary'>{page.kind}</Badge>}
            {page.date && <span>{page.date}</span>}
            <span className='truncate font-mono'>{page.file}</span>
            <span
              aria-live='polite'
              className={status === 'error' ? 'text-destructive' : ''}
            >
              {status === 'error'
                ? 'Could not save; retrying on next edit'
                : status === 'conflict'
                  ? 'Changed elsewhere'
                  : status === 'saved'
                    ? 'Saved'
                    : 'Saving…'}
            </span>
          </div>
        </div>
        <Button
          size='sm'
          variant='outline'
          onClick={() => props.onAsk({ pageId: page.id, pageTitle: draft.title })}
        >
          <MessageSquareIcon data-icon='inline-start' />
          Ask about this
        </Button>
        {!page.id.startsWith('journal/') && (
          <Button
            size='icon-sm'
            variant='ghost'
            aria-label='Add sub-page'
            title='Add sub-page'
            onClick={() => props.onAddSubpage(page.id)}
          >
            <FilePlusIcon />
          </Button>
        )}
        <Button
          size='icon-sm'
          variant='ghost'
          aria-label='Delete page'
          title='Delete page'
          onClick={() => props.onDelete(page.id)}
        >
          <Trash2Icon />
        </Button>
      </div>
      {status === 'conflict' && (
        <Alert>
          <AlertDescription className='flex items-center justify-between gap-2'>
            This page changed somewhere else since you opened it, so your last edit was
            not saved.
            <Button
              size='sm'
              variant='outline'
              onClick={() => {
                latest.current = null
                setStatus('saved')
                setDraft(null)
                refresh()
              }}
            >
              Load latest
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {message && (
        <p role='alert' className='text-xs text-destructive'>
          {message}
        </p>
      )}
      <div
        className='flex min-h-0 flex-1 flex-col'
        onFocusCapture={() => {
          touched.current = true
        }}
        onClickCapture={(event) => {
          const anchor = (event.target as HTMLElement).closest('a')
          const href = anchor?.getAttribute('href')
          if (!href) return
          const { id } = hqPageIdFromHref({ from: props.pageId, href })
          if (!id) return
          event.preventDefault()
          event.stopPropagation()
          flush()
          props.onOpenPage(id)
        }}
      >
        <MarkdownEditor
          ariaLabel={`${draft.title || 'Page'} content`}
          placeholder='Write, or press / for blocks…'
          className='min-h-0 flex-1'
          value={draft.body}
          onChange={(body) => edit({ ...draft, body })}
          onBlur={flush}
          slashCommands={slashCommands}
          fencedBlocks={fencedBlocks}
          resolveImageUrl={(src) => {
            const { path } = hqMediaPath({
              directory: props.directory,
              pageId: props.pageId,
              src,
            })
            return path
              ? apiUrl(
                  '/api/project/media?' +
                    new URLSearchParams({ workspace: 'main', path }),
                )
              : undefined
          }}
          uploadImage={async (upload) => {
            setMessage(null)
            return uploadHqImage({ pageId: props.pageId, file: upload.file })
          }}
          onUploadError={setMessage}
        />
      </div>
      <HqPagePicker
        open={picker !== null}
        title={picker === 'chart' ? 'Embed a chart' : 'Link to a page'}
        placeholder={picker === 'chart' ? 'Search charts…' : 'Search pages…'}
        emptyText={
          picker === 'chart' ? 'No charts yet. Add one in Analytics.' : 'No other pages.'
        }
        items={pickerItems}
        onOpenChange={(open) => {
          if (!open) setPicker(null)
        }}
        onPick={insertPick}
      />
    </div>
  )
}
