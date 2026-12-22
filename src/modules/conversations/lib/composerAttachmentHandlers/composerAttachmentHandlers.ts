import type { Dispatch, SetStateAction } from 'react'

import {
  attachmentLimitError,
  attachmentsFit,
} from '../../core/chatAttachments/chatAttachments'

/**
 * A composer's add, remove, and replace attachment actions. Adding or replacing
 * a file that would push the total past the request limit reports
 * `attachmentLimitError` and keeps the current files; a change that fits clears it.
 */
export function composerAttachmentHandlers(props: {
  attachments: File[]
  setAttachments: Dispatch<SetStateAction<File[]>>
  onError: (error: string | null) => void
}) {
  const accept = (next: File[]): boolean => {
    if (!attachmentsFit({ files: next })) {
      props.onError(attachmentLimitError)
      return false
    }
    props.onError(null)
    return true
  }
  return {
    handlers: {
      onAddAttachments: (files: File[]): void => {
        if (accept([...props.attachments, ...files]))
          props.setAttachments((current) => [...current, ...files])
      },
      onRemoveAttachment: (index: number): void =>
        props.setAttachments((current) =>
          current.filter((_, itemIndex) => itemIndex !== index),
        ),
      onReplaceAttachment: (index: number, file: File): void => {
        const next = props.attachments.map((item, itemIndex) =>
          itemIndex === index ? file : item,
        )
        if (accept(next)) props.setAttachments(next)
      },
    },
  }
}
