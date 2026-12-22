export function isSearchSuggestionQuery(props: { value: string }): { eligible: boolean } {
  const value = props.value.trim()
  return { eligible: value.length >= 2 && value.length <= 200 && !/[.@/:\\]/.test(value) }
}
