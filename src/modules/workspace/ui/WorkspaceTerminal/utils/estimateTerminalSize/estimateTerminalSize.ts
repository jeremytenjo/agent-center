/**
 * The size a hidden terminal will have once shown, from the nearest laid-out
 * ancestor (a hidden dock tab shares its group's area) and the font's cell.
 * A shell started at xterm's default 80x24 and grown later is padded by
 * `screen` with blank rows above its output, so a terminal started in the
 * background (the dev server) starts at its real size instead. null when
 * nothing on the page is laid out yet.
 */
export function estimateTerminalSize(props: {
  element: HTMLElement
  fontFamily: string
  fontSize: number
  /** Width xterm keeps for its scrollbar. */
  scrollbarWidth?: number
}): { size: { cols: number; rows: number } | null } {
  let area: HTMLElement | null = props.element
  while (area && (area.clientWidth === 0 || area.clientHeight === 0))
    area = area.parentElement
  if (!area) return { size: null }
  const probe = document.createElement('span')
  probe.textContent = 'W'.repeat(32)
  probe.style.cssText = `position:absolute;visibility:hidden;white-space:pre;font-family:${props.fontFamily};font-size:${props.fontSize}px;line-height:normal`
  document.body.append(probe)
  const box = probe.getBoundingClientRect()
  probe.remove()
  const cellWidth = box.width / 32
  const cellHeight = Math.ceil(box.height)
  if (!cellWidth || !cellHeight) return { size: null }
  return {
    size: {
      cols: Math.max(
        20,
        Math.floor((area.clientWidth - (props.scrollbarWidth ?? 14)) / cellWidth),
      ),
      rows: Math.max(5, Math.floor(area.clientHeight / cellHeight)),
    },
  }
}
