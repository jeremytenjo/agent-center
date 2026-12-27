import type { Dispatch, SetStateAction } from 'react'

/** A composer's add, remove, and replace attachment actions. */
export function composerAttachmentHandlers(props: {
  attachments: File[]
  setAttachments: Dispatch<SetStateAction<File[]>>
  onError: (error: string | null) => void
}) {
  return {
    handlers: {
      onAddAttachments: (files: File[]): void => {
        props.onError(null)
        props.setAttachments((current) => [...current, ...files])
      },
      onRemoveAttachment: (index: number): void =>
        props.setAttachments((current) =>
          current.filter((_, itemIndex) => itemIndex !== index),
        ),
      onReplaceAttachment: (index: number, file: File): void => {
        props.onError(null)
        props.setAttachments((current) =>
          current.map((item, itemIndex) => (itemIndex === index ? file : item)),
        )
      },
    },
  }
}
