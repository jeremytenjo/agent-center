/** Compact relative timestamp (e.g. "now", "5m", "3h", "2d") for phone list rows. */
export function formatRelativeTime(props: { iso: string }): { label: string } {
  const timestamp = Date.parse(props.iso)
  if (!Number.isFinite(timestamp)) return { label: '' }
  const minutes = Math.max(0, Math.round((Date.now() - timestamp) / 60_000))
  if (minutes < 1) return { label: 'now' }
  if (minutes < 60) return { label: `${minutes}m` }
  const hours = Math.round(minutes / 60)
  if (hours < 24) return { label: `${hours}h` }
  return { label: `${Math.round(hours / 24)}d` }
}

/** Strips common Markdown syntax so single-line conversation previews stay legible. */
export function plainTextPreview(props: { text: string }): { text: string } {
  const cleaned = props.text
    .replace(/```[\s\S]*?```/g, ' [code] ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/(\*\*|__|\*|_|~~)/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return { text: cleaned }
}

/** A byte count as B, KB, or MB. */
export function formatFileSize(props: { bytes: number }): { label: string } {
  const { bytes } = props
  return {
    label:
      bytes >= 1024 * 1024
        ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
        : bytes >= 1024
          ? `${Math.round(bytes / 1024)} KB`
          : `${bytes} B`,
  }
}
