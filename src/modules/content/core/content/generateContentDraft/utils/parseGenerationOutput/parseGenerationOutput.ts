import { generationOutput } from '../../../../../../../schemas/contentGeneration.schema'
import { checkWritingCredentials } from '../../../../writing/checkWritingCredentials/checkWritingCredentials'
import { contentError } from '../../../contentRepository/utils/contentFiles'

/** Parses the model's JSON reply into a draft, refusing oversized or malformed output. */
export function parseGenerationOutput(props: { text: string }) {
  if (Buffer.byteLength(props.text) > 128 * 1024)
    contentError({
      message: 'The model returned more than 128 KiB. Try a shorter format.',
    })
  let output: unknown
  try {
    output = JSON.parse(props.text.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''))
  } catch {
    contentError({
      message:
        'The model did not return structured content. Retry with this model or choose another.',
    })
  }
  const parsed = generationOutput.safeParse(output)
  if (!parsed.success)
    contentError({
      message: 'The model output did not match the draft format. Retry generation.',
    })
  checkWritingCredentials({ value: parsed.data })
  return { output: parsed.data }
}
