import { useEffect, useState } from 'react'
import type { ComposerCommand } from '../ComposerInput'
import {
  commandMenuItems,
  fetchMenuItems,
  type ComposerMenuItem,
  type ComposerTrigger,
} from '../composerMenu/composerMenu'

/** The suggestions for the open trigger: commands at once, then files or skills after a pause. */
export function useComposerSuggestions(props: {
  trigger: ComposerTrigger | null
  availableCommands?: ComposerCommand[]
}) {
  const { trigger } = props
  const [items, setItems] = useState<ComposerMenuItem[]>([])
  const [loading, setLoading] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  useEffect(() => {
    if (!trigger) {
      setItems([])
      setLoading(false)
      return
    }
    let cancelled = false
    let commandItems: ComposerMenuItem[] = []
    if (trigger.kind === 'command') {
      commandItems = commandMenuItems({
        query: trigger.query,
        availableCommands: props.availableCommands,
      })
      setItems(commandItems)
      setActiveIndex(0)
    }
    const timer = window.setTimeout(() => {
      setLoading(true)
      void fetchMenuItems({ trigger })
        .then((next) => {
          if (cancelled) return
          if (trigger.kind === 'command') {
            // Commands are already listed; skills follow them, so keep the selection.
            setItems([...commandItems, ...next])
            return
          }
          setItems(next)
          setActiveIndex(0)
        })
        .catch(() => {
          if (!cancelled) setItems(commandItems)
        })
        .finally(() => {
          if (!cancelled) setLoading(false)
        })
    }, 120)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [trigger?.kind, trigger?.query])
  return { items, setItems, loading, setLoading, activeIndex, setActiveIndex }
}
