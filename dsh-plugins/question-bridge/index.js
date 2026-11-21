import { randomUUID } from 'node:crypto'
import { readFile, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
const pollMs = 150
const timeoutMs = 30 * 60 * 1000
const wait = (ms, signal) =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new Error('Cancelled.'))
      return
    }
    const timer = setTimeout(resolve, ms)
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer)
        reject(signal.reason ?? new Error('Cancelled.'))
      },
      { once: true },
    )
  })
export function installQuestionBridge(ctx) {
  ctx.on('user-questions/request', async (request, next) => {
    if (request.agent === undefined) return next()
    const directory = process.env.FM_QUESTION_DIR
    if (!directory) return next()
    const id = randomUUID()
    const questionFile = join(directory, `question-${id}.json`)
    const answerFile = join(directory, `answer-${id}.json`)
    await writeFile(
      questionFile,
      JSON.stringify({
        id,
        questions: request.questions,
        createdAt: new Date().toISOString(),
      }),
      'utf8',
    )
    const deadline = Date.now() + timeoutMs
    try {
      while (Date.now() < deadline) {
        if (request.signal?.aborted)
          throw request.signal.reason ?? new Error('The question was cancelled.')
        try {
          const raw = await readFile(answerFile, 'utf8')
          return JSON.parse(raw)
        } catch {
          await wait(pollMs, request.signal)
        }
      }
      throw new Error('The question timed out before an answer arrived.')
    } finally {
      await unlink(answerFile).catch(() => undefined)
      await unlink(questionFile).catch(() => undefined)
    }
  })
}
