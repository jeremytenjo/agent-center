import { useEffect, useState, type CSSProperties } from 'react'

import { cn } from '../../../../lib/utils'
import { apiUrl } from '../../../../utils/api'
import { emailContactPhotoPath } from '../utils/emailApi/emailApi'
import { getSenderInitials } from '../utils/messageFormatting/messageFormatting'

const SIZE_CLASSES: Record<'sm' | 'md' | 'lg', string> = {
  sm: 'size-7 text-[10px]',
  md: 'size-9 text-xs',
  lg: 'size-10 text-xs',
}

/**
 * Circular sender avatar that displays a contact photo when available and
 * falls back cleanly to sender initials if none exists or loading fails.
 */
export function EmailContactAvatar(props: {
  accountId: string
  name: string
  email: string
  hasPhoto: boolean
  size?: 'sm' | 'md' | 'lg'
  selected?: boolean
  /** Shows one letter, for avatars too small for two. */
  singleInitial?: boolean
  className?: string
  style?: CSSProperties
}) {
  const size = props.size ?? 'lg'
  const normalizedEmail = props.email.trim().toLowerCase()
  const photoSrc =
    props.hasPhoto && normalizedEmail
      ? apiUrl(
          emailContactPhotoPath({
            accountId: props.accountId,
            email: normalizedEmail,
          }),
        )
      : null
  const [failedSrc, setFailedSrc] = useState<string | null>(null)

  useEffect(() => {
    if (failedSrc && failedSrc !== photoSrc) {
      setFailedSrc(null)
    }
  }, [failedSrc, photoSrc])

  const showPhoto = Boolean(photoSrc && failedSrc !== photoSrc)
  const { initials } = getSenderInitials({ name: props.name })

  return (
    <span
      aria-hidden='true'
      className={cn(
        'relative flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold',
        SIZE_CLASSES[size],
        props.selected
          ? 'bg-background/80 text-foreground'
          : 'bg-secondary text-secondary-foreground',
        props.className,
      )}
      style={props.style}
    >
      {showPhoto && photoSrc ? (
        <img
          src={photoSrc}
          alt=''
          loading='lazy'
          decoding='async'
          onError={() => setFailedSrc(photoSrc)}
          className='size-full object-cover'
        />
      ) : props.singleInitial ? (
        initials.charAt(0)
      ) : (
        initials
      )}
    </span>
  )
}
