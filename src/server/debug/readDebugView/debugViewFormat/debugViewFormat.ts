import type { RouteContext } from '../../../api/routeContext/routeContext'
import { resolveUserDataDirectory } from '../../../../core/storage/resolveUserDataDirectory/resolveUserDataDirectory'
import { redactActivityText } from '../../../../core/activity/conversationContext/conversationContext'
import { execFile } from 'node:child_process'

export const bytes = (size: number): string => {
  if (size < 1024) return `${size} B`
  if (size < 1024 ** 2) return `${(size / 1024).toFixed(1)} KB`
  if (size < 1024 ** 3) return `${(size / 1024 ** 2).toFixed(1)} MB`
  return `${(size / 1024 ** 3).toFixed(1)} GB`
}

export const duration = (seconds: number): string => {
  const rounded = Math.max(0, Math.floor(seconds))
  const days = Math.floor(rounded / 86400)
  const hours = Math.floor((rounded % 86400) / 3600)
  const minutes = Math.floor((rounded % 3600) / 60)
  return days
    ? `${days}d ${hours}h`
    : hours
      ? `${hours}h ${minutes}m`
      : `${minutes}m ${rounded % 60}s`
}

export const field = (label: string, value: string | number) => ({
  label,
  value: String(value),
})

export const timestamp = (value?: string | null): string => value ?? '—'

export const globalRoot = (context: RouteContext): string =>
  process.env.AGENT_CENTER_GLOBAL_SETTINGS_ROOT || context.options.root

export const userData = (): string => resolveUserDataDirectory({}).userDataDirectory

export const cleanLog = (message: string): string =>
  redactActivityText({ text: message }).text.slice(0, 2000)

export function diskUsage(path: string): Promise<string> {
  if (process.platform === 'win32') return Promise.resolve('Unavailable')
  return new Promise((resolve) =>
    execFile('du', ['-sk', path], { timeout: 2500, maxBuffer: 4096 }, (error, stdout) => {
      const kb = Number(stdout.split(/\s+/)[0])
      resolve(error || !Number.isFinite(kb) ? 'Unavailable' : bytes(kb * 1024))
    }),
  )
}
