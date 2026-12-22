import type { KeyboardEvent } from 'react'

/** Moves actual keyboard focus between a search field and its primary results.
 * Secondary row actions retain their regular Tab order and activation keys.
 */
export function handleSearchNavigation(event: KeyboardEvent<HTMLElement>): void {
  if (
    event.defaultPrevented ||
    event.nativeEvent.isComposing ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey ||
    !['ArrowDown', 'ArrowUp', 'Escape', 'Enter'].includes(event.key)
  )
    return

  const scope = event.currentTarget
  const input = scope.querySelector<HTMLInputElement>('[data-search-input]')
  const target = event.target
  if (!input || !(target instanceof HTMLElement) || !scope.contains(target)) return
  if (target !== input && !target.hasAttribute('data-search-result')) return
  const results = Array.from(
    scope.querySelectorAll<HTMLElement>('[data-search-result]'),
  ).filter(
    (result) =>
      !result.matches(':disabled, [aria-disabled="true"]') &&
      result.getClientRects().length > 0 &&
      getComputedStyle(result).visibility === 'visible',
  )
  const index = results.indexOf(target)
  if (target !== input && index < 0) return

  if (
    event.key === 'Enter' &&
    target === input &&
    !input.form &&
    input.value.trim() &&
    results[0]
  ) {
    event.preventDefault()
    results[0].click()
    return
  }

  let next: HTMLElement | undefined
  if (event.key === 'ArrowDown') next = results[index + 1]
  else if (event.key === 'ArrowUp')
    next = target === input ? results.at(-1) : (results[index - 1] ?? input)
  else if (event.key === 'Escape' && target !== input) next = input
  else return

  event.preventDefault()
  if (!next) return
  next.focus({ preventScroll: true })
  next.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}
