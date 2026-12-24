import { useState, type MutableRefObject } from 'react'
import type { Editor } from '@tiptap/react'
import { matchesAcceptedMedia } from '../utils/markdownMediaKind/markdownMediaKind'
import type { MarkdownImageUpload } from '../MarkdownEditor'

/**
 * Uploads accepted media files in order and inserts each as an image at the
 * cursor or the drop position. Returns whether the files were handled.
 */
export function useMediaInsert(props: {
  accept: string
  callbacks: MutableRefObject<{
    uploadImage?: MarkdownImageUpload
    onUploadError?: (message: string) => void
  }>
}) {
  const { accept, callbacks } = props
  const [uploading, setUploading] = useState(false)
  const insertMedia = (editor: Editor, files: File[], position?: number): boolean => {
    const mediaFiles = files.filter(
      (file) => matchesAcceptedMedia({ file, accept }).accepted,
    )
    if (!mediaFiles.length) return false
    const upload = callbacks.current.uploadImage
    if (!upload) {
      callbacks.current.onUploadError?.('Media uploads are not supported here.')
      return true
    }
    setUploading(true)
    void mediaFiles
      .reduce<Promise<void>>(
        (previous, file) =>
          previous.then(async () => {
            const result = await upload({ file })
            if (!result) return
            const chain = editor.chain().focus()
            ;(position === undefined ? chain : chain.setTextSelection(position))
              .setImage({ src: result.src, alt: file.name.replace(/\.[^.]+$/, '') })
              .run()
          }),
        Promise.resolve(),
      )
      .catch((error: unknown) =>
        callbacks.current.onUploadError?.(
          error instanceof Error ? error.message : 'Could not upload the media file.',
        ),
      )
      .finally(() => setUploading(false))
    return true
  }
  return { uploading, insertMedia }
}
