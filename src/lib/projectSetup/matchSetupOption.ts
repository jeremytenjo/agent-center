export type SetupStepOption = {
  id: string
  label: string
  description?: string
  recommended?: boolean
}

const fillers = new Set(['a', 'an', 'the', 'my', 'it', 'use', 'with', 'please'])

const words = (text: string): string[] =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((word) => word && !fillers.has(word))

/**
 * The option a typed answer names: its number, or words that each start a word
 * of exactly one option's label ("subscription", "init", "not now"). Returns
 * null when nothing or more than one option fits, so the text can be sent as
 * an ordinary message instead.
 */
export function matchSetupOption(props: {
  text: string
  options: SetupStepOption[]
}): string | null {
  const typed = words(props.text)
  if (typed.length === 0) return null
  const number = Number(props.text.trim())
  if (Number.isInteger(number) && number >= 1 && number <= props.options.length)
    return props.options[number - 1]!.id
  const fits = props.options.filter((option) => {
    const label = words(option.label)
    return typed.every((word) => label.some((part) => part.startsWith(word)))
  })
  return fits.length === 1 ? fits[0]!.id : null
}
