/**
 * Capitalizes each all-lowercase word in a display name while leaving mixed
 * case and acronyms alone. Storage keeps the authored name.
 */
export function capitalizeName(value: string): string {
  return value.replace(
    /\b[a-z][a-z]*\b/g,
    (word) => `${word[0]!.toUpperCase()}${word.slice(1)}`,
  )
}
