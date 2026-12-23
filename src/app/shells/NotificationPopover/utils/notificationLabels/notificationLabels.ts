import type { NotificationScopeView } from '../../notificationSources/notificationSources'

export const scopeLabel = (props: { scope: NotificationScopeView }): string => {
  if (props.scope.kind === 'global') return 'All agents'
  if (props.scope.kind === 'feature') return 'This feature'
  return 'This agent'
}

export const formatRelative = (props: { iso: string }): string => {
  const time = Date.parse(props.iso)
  if (!Number.isFinite(time)) return ''
  const seconds = Math.max(0, Math.floor((Date.now() - time) / 1000))
  if (seconds < 60) return 'Just now'
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h ago`
  return `${Math.floor(seconds / 86_400)}d ago`
}
