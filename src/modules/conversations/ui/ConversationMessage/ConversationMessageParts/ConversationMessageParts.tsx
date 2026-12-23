import type { ConversationError } from '../../../lib/parseConversationError/parseConversationError'
import { featureChatAttachmentUrl } from '../../../lib/featureChatAttachments/featureChatAttachments'
import { ChatAttachment as SharedChatAttachment } from '../../ChatAttachment/ChatAttachment'

export function ConversationErrorText(props: { error: ConversationError }) {
  const meta = [
    props.error.status
      ? /^\d+$/.test(props.error.status)
        ? `HTTP ${props.error.status}`
        : props.error.status
      : '',
    props.error.type ?? '',
    props.error.code ?? '',
  ].filter(Boolean)
  return (
    <div className='flex min-w-0 flex-col gap-2'>
      <p className='text-xs leading-relaxed whitespace-pre-wrap break-words [overflow-wrap:anywhere]'>
        {props.error.message}
      </p>
      {meta.length ? (
        <p className='font-mono text-[10px] opacity-70'>{meta.join(' · ')}</p>
      ) : null}
      <details>
        <summary className='w-fit cursor-pointer text-[10px] opacity-70 underline-offset-2 hover:underline'>
          Show raw response
        </summary>
        <pre className='mt-1 max-h-64 overflow-auto rounded-md border border-destructive/20 bg-background/50 p-2 font-mono text-[10px] whitespace-pre-wrap break-words text-muted-foreground'>
          {props.error.details}
        </pre>
      </details>
    </div>
  )
}

export function ChatAttachment(props: {
  featureId: string
  name: string
  thumbnail?: boolean
}) {
  const resolved = featureChatAttachmentUrl({
    featureId: props.featureId,
    token: props.name,
  })
  return (
    <SharedChatAttachment
      src={resolved.url}
      name={resolved.name}
      thumbnail={props.thumbnail}
    />
  )
}
