import { z } from 'zod'

import { messageQueueTargetSchema } from '../../../messageQueue/messageQueueStore/messageQueueStore'

const text = z.string().max(12000)

/** A queue request as the project server sends it to the runtime supervisor. */
export const messageQueueRequestSchema = z
  .object({
    target: messageQueueTargetSchema,
    request: z.discriminatedUnion('action', [
      z.object({ action: z.literal('view') }).strict(),
      z
        .object({
          action: z.literal('enqueue'),
          message: text,
          attachments: z
            .array(
              z
                .object({
                  name: z.string().min(1).max(255),
                  uploadId: z.string().regex(/^[a-f0-9-]{36}$/),
                })
                .strict(),
            )
            .max(20),
          queuedAt: z.string().max(40).optional(),
        })
        .strict(),
      z
        .object({
          action: z.literal('update'),
          messageId: z.string().min(1),
          message: text,
        })
        .strict(),
      z.object({ action: z.literal('remove'), messageId: z.string().min(1) }).strict(),
      z.object({ action: z.literal('sendNow'), messageId: z.string().min(1) }).strict(),
      z.object({ action: z.literal('resume') }).strict(),
    ]),
  })
  .strict()

export type MessageQueueRequest = z.infer<typeof messageQueueRequestSchema>
