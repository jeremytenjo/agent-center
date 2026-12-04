import { useId, useState, type ReactNode } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Alert, AlertDescription } from '../ui/alert'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog'
import { Field, FieldLabel } from '../ui/field'
import { Input } from '../ui/input'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/select'
import { Textarea } from '../ui/textarea'
import {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
  EmptyMedia,
  EmptyContent,
} from '../ui/empty'
import { Button } from '../ui/button'

export function StudioError(props: { error: unknown }) {
  if (!props.error) return null
  return (
    <Alert variant='destructive' role='alert'>
      <AlertDescription>
        {props.error instanceof Error ? props.error.message : String(props.error)}
      </AlertDescription>
    </Alert>
  )
}

export function StudioSelect(props: {
  label: string
  value: string
  options: { value: string; label: string }[]
  onChange: (value: string) => void
  disabled?: boolean
  hideLabel?: boolean
}) {
  const id = useId()
  return (
    <Field className='min-w-0 gap-1'>
      <FieldLabel htmlFor={id} className={props.hideLabel ? 'sr-only' : undefined}>
        {props.label}
      </FieldLabel>
      <Select
        value={props.value}
        onValueChange={props.onChange}
        disabled={props.disabled}
      >
        <SelectTrigger id={id} size='sm' className='w-full'>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {props.options.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </Field>
  )
}

export function StudioText(props: {
  label: string
  value: string
  onChange: (value: string) => void
  multiline?: boolean
  placeholder?: string
  disabled?: boolean
  hideLabel?: boolean
}) {
  const id = useId()
  return (
    <Field className='min-w-0 gap-1'>
      <FieldLabel htmlFor={id} className={props.hideLabel ? 'sr-only' : undefined}>
        {props.label}
      </FieldLabel>
      {props.multiline ? (
        <Textarea
          id={id}
          value={props.value}
          onChange={(event) => props.onChange(event.target.value)}
          placeholder={props.placeholder}
          disabled={props.disabled}
        />
      ) : (
        <Input
          id={id}
          value={props.value}
          onChange={(event) => props.onChange(event.target.value)}
          placeholder={props.placeholder}
          disabled={props.disabled}
          className='h-8'
        />
      )}
    </Field>
  )
}

export type StudioConfirmation = {
  title: string
  message: string
  action: string
  confirm: () => void
}
export function StudioConfirm(props: {
  confirmation: StudioConfirmation | null
  onClose: () => void
}) {
  return (
    <AlertDialog
      open={Boolean(props.confirmation)}
      onOpenChange={(open) => {
        if (!open) props.onClose()
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{props.confirmation?.title}</AlertDialogTitle>
          <AlertDialogDescription>{props.confirmation?.message}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={() => props.confirmation?.confirm()}>
            {props.confirmation?.action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export function StudioEmpty(props: {
  title: string
  description?: string
  action?: { label: string; run: () => void; disabled?: boolean }
  icon?: ReactNode
  bordered?: boolean
}) {
  return (
    <Empty className={props.bordered ? 'min-h-64 rounded-xl border bg-card' : undefined}>
      <EmptyHeader>
        {props.icon && <EmptyMedia variant='icon'>{props.icon}</EmptyMedia>}
        <EmptyTitle>{props.title}</EmptyTitle>
        {props.description && <EmptyDescription>{props.description}</EmptyDescription>}
      </EmptyHeader>
      {props.action && (
        <EmptyContent>
          <Button
            size='sm'
            variant={props.bordered ? 'outline' : 'default'}
            onClick={props.action.run}
            disabled={props.action.disabled}
          >
            {props.action.label}
          </Button>
        </EmptyContent>
      )}
    </Empty>
  )
}

export function StudioMarkdown(props: {
  body: string
  mediaUrl?: (source: string) => string | undefined
}) {
  return (
    <div className='flex flex-col gap-3 break-words [&_a]:underline [&_blockquote]:border-l [&_blockquote]:pl-3 [&_h1]:text-xl [&_h2]:text-lg [&_h3]:font-semibold [&_ol]:list-decimal [&_ol]:pl-5 [&_pre]:overflow-auto [&_pre]:rounded [&_pre]:bg-muted [&_pre]:p-3 [&_ul]:list-disc [&_ul]:pl-5'>
      <Markdown
        skipHtml
        remarkPlugins={[remarkGfm]}
        components={{
          img: ({ src, alt }) => {
            const url = typeof src === 'string' && props.mediaUrl?.(src)
            return url ? (
              <img
                src={url}
                alt={alt ?? ''}
                loading='lazy'
                className='max-h-80 object-contain'
              />
            ) : (
              <span>{alt || 'Image'}</span>
            )
          },
          a: ({ href, children }) => {
            const url = href && props.mediaUrl?.(href)
            const link = url || (href && /^https?:\/\//i.test(href) ? href : undefined)
            return link ? (
              <a href={link} target='_blank' rel='noopener noreferrer'>
                {children}
              </a>
            ) : (
              <span>{children}</span>
            )
          },
        }}
      >
        {props.body}
      </Markdown>
    </div>
  )
}

export function StudioSection(props: {
  title: string
  children: ReactNode
  open?: boolean
  lazy?: boolean
}) {
  const [expanded, setExpanded] = useState(Boolean(props.open))
  return (
    <details
      open={props.open}
      onToggle={(event) => setExpanded(event.currentTarget.open)}
      className='border-b'
    >
      <summary className='cursor-pointer px-3 py-2 text-sm font-medium focus-visible:outline-ring'>
        {props.title}
      </summary>
      <div className='flex flex-col gap-3 px-3 pb-3'>
        {(!props.lazy || expanded) && props.children}
      </div>
    </details>
  )
}
