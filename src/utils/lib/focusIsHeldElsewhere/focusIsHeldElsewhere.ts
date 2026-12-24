/**
 * True while focus sits in an open overlay or an editable field outside
 * `within`. Code that focuses something on its own (an auto-focused composer,
 * a question card that appears while an agent runs) checks this first, so it
 * never pulls the caret out of a note or field the person is typing in.
 */
export const focusIsHeldElsewhere = (props: { within: HTMLElement | null }): boolean => {
  if (typeof document === 'undefined') return false
  const active = document.activeElement
  if (!(active instanceof HTMLElement) || active === document.body) return false
  if (props.within && props.within.contains(active)) return false
  if (
    active.closest(
      '[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"],[data-radix-popper-content-wrapper]',
    )
  )
    return true
  return (
    active.isContentEditable ||
    active instanceof HTMLTextAreaElement ||
    active instanceof HTMLSelectElement ||
    (active instanceof HTMLInputElement &&
      !['button', 'checkbox', 'radio', 'submit', 'reset'].includes(active.type))
  )
}
