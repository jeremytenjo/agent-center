/** Device pixels of the 18 point menu bar icon at 2x. */
const size = 36

const segmentDistance = (props: {
  x: number
  y: number
  from: [number, number]
  to: [number, number]
}): number => {
  const [ax, ay] = props.from
  const [bx, by] = props.to
  const dx = bx - ax
  const dy = by - ay
  const along = Math.max(
    0,
    Math.min(1, ((props.x - ax) * dx + (props.y - ay) * dy) / (dx * dx + dy * dy)),
  )
  return Math.hypot(props.x - (ax + along * dx), props.y - (ay + along * dy))
}

/**
 * An arrow in a circle, the title bar's Promote icon, as a 36 by 36 pixel
 * bitmap for a macOS template image. Only alpha carries the shape, so macOS
 * tints it to match the menu bar.
 */
export function promoteIconBitmap(): { bitmap: Buffer; size: number } {
  const center = size / 2
  const radius = 15
  const halfStroke = 1.5
  const segments: [[number, number], [number, number]][] = [
    [
      [center, 24],
      [center, 12],
    ],
    [
      [12, 18],
      [center, 12],
    ],
    [
      [24, 18],
      [center, 12],
    ],
  ]
  const bitmap = Buffer.alloc(size * size * 4)
  Array.from({ length: size * size }).forEach((_, index) => {
    const x = (index % size) + 0.5
    const y = Math.floor(index / size) + 0.5
    const distance = Math.min(
      Math.abs(Math.hypot(x - center, y - center) - radius),
      ...segments.map(([from, to]) => segmentDistance({ x, y, from, to })),
    )
    const coverage = Math.max(0, Math.min(1, halfStroke + 0.5 - distance))
    bitmap[index * 4 + 3] = Math.round(coverage * 255)
  })
  return { bitmap, size }
}
