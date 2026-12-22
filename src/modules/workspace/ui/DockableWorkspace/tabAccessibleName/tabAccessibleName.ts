import { createContext, useContext, useEffect } from 'react'

/**
 * Dockview names each tab with its panel title (`aria-label`). A tab title
 * that shows more than its label, such as a count badge, sets a fuller name
 * here so the accessible name still contains the visible text (WCAG 2.5.3).
 */
export const TabAccessibleNameContext = createContext<(name: string | null) => void>(
  () => undefined,
)

/** Names the enclosing dock tab; `null` restores the panel's label. */
export function useTabAccessibleName(props: { name: string | null }): void {
  const setName = useContext(TabAccessibleNameContext)
  useEffect(() => {
    setName(props.name)
  }, [setName, props.name])
  useEffect(() => () => setName(null), [setName])
}
