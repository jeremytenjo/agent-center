/** A Chrome user agent, so hosted sign-in does not treat the preview as an embedded app. */
export function previewUserAgent(props: {
  platform: NodeJS.Platform
  chrome: string
}): string {
  const platform =
    props.platform === 'win32'
      ? 'Windows NT 10.0; Win64; x64'
      : props.platform === 'darwin'
        ? 'Macintosh; Intel Mac OS X 10_15_7'
        : 'X11; Linux x86_64'
  return `Mozilla/5.0 (${platform}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${props.chrome} Safari/537.36`
}
