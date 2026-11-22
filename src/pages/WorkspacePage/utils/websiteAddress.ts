export function websiteAddress(props: { value: string }): { url: URL } {
  const value = props.value.trim()
  if (!value || /\s/.test(value)) throw new Error('Enter a valid website address.')
  const hasScheme = /^[a-z][a-z\d+.-]*:(?!\d)/i.test(value)
  const url = new URL(hasScheme ? value : `https://${value}`)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
    throw new Error('Enter a valid website address.')
  return { url }
}

export function browserAddress(props: { value: string }): { url: URL } {
  const value = props.value.trim()
  if (!value) throw new Error('Enter a website address or search term.')
  if (/^[a-z][a-z\d+.-]*:(?!\d)/i.test(value)) return websiteAddress({ value })
  if (
    !/\s/.test(value) &&
    (/^(localhost)([:/]|$)/i.test(value) ||
      value.includes('.') ||
      /^\d+\.\d+\.\d+\.\d+/.test(value))
  )
    return websiteAddress({ value })
  const url = new URL('https://www.google.com/search')
  url.searchParams.set('q', value)
  return { url }
}
