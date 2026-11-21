export function websiteAddress(props: { value: string }): { url: URL } {
  const value = props.value.trim()
  if (!value || /\s/.test(value)) throw new Error('Enter a valid website address.')
  const hasScheme = /^[a-z][a-z\d+.-]*:(?!\d)/i.test(value)
  const url = new URL(hasScheme ? value : `https://${value}`)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
    throw new Error('Enter a valid website address.')
  return { url }
}
