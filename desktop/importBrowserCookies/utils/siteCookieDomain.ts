import { isIP } from 'node:net'

/**
 * The domain whose cookies belong to a site's sign-in. Sign-in services often
 * keep their session on a sibling host (for example `clerk.example.com` for
 * `app.example.com`), so named hosts widen to their registrable domain.
 * This is a heuristic without the public suffix list: a short second label
 * under a two-letter top-level domain (`co.uk`) keeps three labels.
 */
export function siteCookieDomain(props: { host: string }): { domain: string } {
  const host = props.host.toLowerCase().replace(/^\[|\]$/g, '')
  if (isIP(host) || !host.includes('.')) return { domain: host }
  const labels = host.split('.')
  const country =
    labels.length >= 3 &&
    labels[labels.length - 1].length === 2 &&
    labels[labels.length - 2].length <= 3
  return { domain: labels.slice(country ? -3 : -2).join('.') }
}

/** Whether a cookie host key (`.example.com` or `app.example.com`) belongs to the domain. */
export function cookieInSiteDomain(props: { hostKey: string; domain: string }): boolean {
  const host = props.hostKey.toLowerCase().replace(/^\./, '')
  return host === props.domain || host.endsWith(`.${props.domain}`)
}
