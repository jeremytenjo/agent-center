import { useState } from 'react'

/** The composer is keyed by account or thread; persist its text as it is typed. */
export function useEmailDraftText(props: {
  key: string
  initialValue?: string
}): [string, (value: string) => void] {
  const [value, setValue] = useState(() => {
    try {
      return localStorage.getItem(props.key) ?? props.initialValue ?? ''
    } catch {
      return props.initialValue ?? ''
    }
  })
  return [
    value,
    (next) => {
      setValue(next)
      try {
        if (next) localStorage.setItem(props.key, next)
        else localStorage.removeItem(props.key)
      } catch {
        /* The current draft remains available in memory. */
      }
    },
  ]
}
