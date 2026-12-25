import { useMemo, useRef, useState } from 'react'
import type { Editor, Range } from '@tiptap/core'
import { BarChart3Icon, FileTextIcon } from 'lucide-react'

import { Alert, AlertDescription } from '../../../../components/ui/alert'
import { Badge } from '../../../../components/ui/badge'
import { Button } from '../../../../components/ui/button'
import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import { Skeleton } from '../../../../components/ui/skeleton'
import { MarkdownEditor } from '../../../../components/markdown/MarkdownEditor/MarkdownEditor'
import type { SlashCommand } from '../../../../components/markdown/MarkdownEditor/utils/slashCommands/slashCommands'
import { apiUrl } from '../../../../utils/api/api/api'
import type { HqChartSpec } from '../../../../schemas/hq.schema'
import { HqChartBlock } from '../HqChart/HqChart'
import { HqPagePicker, type HqPickerItem } from '../HqPagePicker/HqPagePicker'
import { uploadHqImage, type HqPageResponse } from '../utils/hqApi/hqApi'
import {
  useHqPageDraft,
  type Draft,
  type SaveStatus,
} from './useHqPageDraft/useHqPageDraft'
import {
  hqMediaPath,
  hqPageHref,
  hqPageIdFromHref,
} from '../utils/hqPageLinks/hqPageLinks'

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
  canUploadImages?: boolean
  onOpenPage: (id: string) => void
}) {
  const { data, error, draft, status, touched, flush, edit, loadLatest } = useHqPageDraft(
    {
      pageId: props.pageId,
    },
  )
  const [message, setMessage] = useState<string | null>(null)
  const picking = useHqPicker(props)

  if (error && !draft)
    return (
      <Alert variant='destructive' className='m-4'>
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    )
  if (!draft || !data) return <HqPageSkeleton />

  return (
    <div className='flex h-full min-h-0 flex-col gap-3 p-4'>
      <HqPageHeading
        page={data.page}
        draft={draft}
        status={status}
        onFocus={() => {
          touched.current = true
        }}
        onTitleChange={(title) => edit({ ...draft, title })}
        onBlur={flush}
      />
      {status === 'conflict' && (
        <Alert>
          <AlertDescription className='flex items-center justify-between gap-2'>
            This page changed somewhere else since you opened it, so your last edit was
            not saved.
            <Button size='sm' variant='outline' onClick={loadLatest}>
              Load latest
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {message && <ErrorMessage size='sm' message={message} />}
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
          slashCommands={picking.slashCommands}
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
          {...(props.canUploadImages !== false
            ? {
                uploadImage: async (upload: { file: File }) => {
                  setMessage(null)
                  return uploadHqImage({ pageId: props.pageId, file: upload.file })
                },
                onUploadError: setMessage,
              }
            : {})}
        />
      </div>
      <HqPagePicker
        open={picking.picker !== null}
        title={picking.picker === 'chart' ? 'Embed a chart' : 'Link to a page'}
        placeholder={picking.picker === 'chart' ? 'Search charts…' : 'Search pages…'}
        emptyText={
          picking.picker === 'chart'
            ? 'No charts yet. Add one in Analytics.'
            : 'No other pages.'
        }
        items={picking.pickerItems}
        onOpenChange={(open) => {
          if (!open) picking.setPicker(null)
        }}
        onPick={picking.insertPick}
      />
    </div>
  )
}

/** The `/` commands that link a page or embed a chart, and the picker they open. */
function useHqPicker(props: {
  pageId: string
  pages: HqPickerItem[]
  charts: HqChartSpec[]
}) {
  const [picker, setPicker] = useState<'page' | 'chart' | null>(null)
  const pickRange = useRef<{ editor: Editor; range: Range } | null>(null)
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
  return { picker, setPicker, slashCommands, pickerItems, insertPick }
}

function HqPageSkeleton() {
  return (
    <div
      role='status'
      aria-label='Loading page'
      className='flex h-full min-h-0 flex-col gap-3 p-4'
    >
      <div className='flex flex-col gap-2'>
        <Skeleton className='h-8 w-2/5' />
        <div className='flex flex-wrap items-center gap-2'>
          <Skeleton className='h-4 w-16 rounded-full' />
          <Skeleton className='h-4 w-24' />
          <Skeleton className='h-4 w-40' />
        </div>
      </div>
      <div className='mt-2 flex flex-col gap-3'>
        <Skeleton className='h-4 w-full max-w-2xl' />
        <Skeleton className='h-4 w-11/12 max-w-2xl' />
        <Skeleton className='h-4 w-4/5 max-w-xl' />
        <Skeleton className='mt-3 h-5 w-48' />
        <Skeleton className='h-4 w-full max-w-2xl' />
        <Skeleton className='h-4 w-5/6 max-w-xl' />
        <Skeleton className='h-4 w-2/3 max-w-lg' />
      </div>
    </div>
  )
}

function HqPageHeading(props: {
  page: HqPageResponse['page']
  draft: Draft
  status: SaveStatus
  onFocus: () => void
  onTitleChange: (title: string) => void
  onBlur: () => void
}) {
  const { page, draft, status } = props
  return (
    <div className='flex items-start gap-2'>
      <div className='flex min-w-0 flex-1 flex-col gap-1'>
        <input
          aria-label='Page title'
          value={draft.title}
          placeholder='Untitled'
          onFocus={props.onFocus}
          onChange={(event) => props.onTitleChange(event.target.value)}
          onBlur={props.onBlur}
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
    </div>
  )
}
