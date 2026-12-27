import { z } from 'zod'

import { apiUpload } from '../../../../utils/api/api/api'

const uploadedAttachmentSchema = z.object({
  uploadId: z.string().min(1),
  name: z.string().min(1),
})

export type UploadedChatAttachment = z.infer<typeof uploadedAttachmentSchema>

/**
 * Streams each file directly to the server as raw bytes so attachments never
 * base64-encode into memory, JSON, or the runtime supervisor socket.
 */
export async function uploadChatAttachments(props: {
  files: File[]
  scope?: 'global'
}): Promise<{ attachments: UploadedChatAttachment[] }> {
  const attachments: UploadedChatAttachment[] = []
  for (const file of props.files) {
    const query = new URLSearchParams({ name: file.name })
    if (props.scope === 'global') query.set('scope', 'global')
    const uploaded = await apiUpload({
      path: `/api/chat-attachments?${query.toString()}`,
      body: file,
      schema: uploadedAttachmentSchema,
    })
    attachments.push(uploaded)
  }
  return { attachments }
}
