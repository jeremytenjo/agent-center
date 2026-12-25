export type LoadErrorDescription = {
  kind: 'offline' | 'unreachable' | 'timeout' | 'server' | 'other'
  title: string
  body: string
  /** The raw message, when the title and body already say what it means. */
  details?: string
}

// What browsers put in a TypeError when fetch never got a response:
// Safari says "Load failed", Chrome "Failed to fetch", Firefox "NetworkError…".
const networkFailure =
  /^(load failed|failed to fetch|networkerror when attempting to fetch resource\.?|network ?error|the network connection was lost\.?|could not connect to the server\.?)$/i
const timeout = /timed? ?out|timeout/i
const serverStatus = /^(5\d\d)\b/

/**
 * Turns a load error into words a person can act on. Browser network errors
 * ("Load failed") say nothing on their own, so they become a cause and a next
 * step, with the raw text kept as details.
 */
export function describeLoadError(props: {
  message: string
  online?: boolean
  /** The page runs on a phone through the phone gateway, reached over Tailscale. */
  phone?: boolean
}): LoadErrorDescription {
  const message = props.message.trim()
  if (props.online === false)
    return {
      kind: 'offline',
      title: 'You are offline',
      body: 'Connect to the internet and Agent Center will try again.',
      details: message || undefined,
    }
  if (networkFailure.test(message) && props.phone)
    return {
      kind: 'unreachable',
      title: 'Can’t reach your Mac',
      body: 'Check that Tailscale is connected on this phone, and that your Mac is awake with Agent Center open.',
      details: message,
    }
  if (networkFailure.test(message))
    return {
      kind: 'unreachable',
      title: 'Can’t reach Agent Center',
      body: 'Make sure your Mac is awake and Agent Center is open, then try again.',
      details: message,
    }
  if (timeout.test(message))
    return {
      kind: 'timeout',
      title: 'Agent Center is taking too long',
      body: 'It may be busy. Try again in a moment.',
      details: message,
    }
  if (serverStatus.test(message))
    return {
      kind: 'server',
      title: 'Agent Center ran into a problem',
      body: 'Try again. If it keeps happening, restart Agent Center.',
      details: message,
    }
  return {
    kind: 'other',
    title: 'Couldn’t load this page',
    body: message || 'Something went wrong. Try again.',
  }
}
