import { existsSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'

export function object(props: { value: unknown }): { value: Record<string, unknown> } {
  return {
    value:
      props.value && typeof props.value === 'object' && !Array.isArray(props.value)
        ? (props.value as Record<string, unknown>)
        : {},
  }
}

export function field(props: { value: unknown }): { value?: string } {
  return {
    value:
      typeof props.value === 'string' &&
      props.value.length > 0 &&
      props.value.length <= 512
        ? props.value
        : undefined,
  }
}

export function timestamp(props: { value: unknown }): { at?: string } {
  if (
    typeof props.value !== 'number' &&
    (typeof props.value !== 'string' || !/^\d{4}-\d\d-\d\dT/.test(props.value))
  )
    return {}
  const date = new Date(props.value)
  return {
    at:
      Number.isFinite(date.getTime()) &&
      date.getUTCFullYear() >= 1970 &&
      date.getUTCFullYear() <= 9999
        ? date.toISOString()
        : undefined,
  }
}

export function blocks(props: { value: unknown; types: string[] }): { text?: string } {
  if (typeof props.value === 'string') return { text: props.value.slice(0, 42_000) }
  if (!Array.isArray(props.value)) return {}
  const text = props.value.slice(0, 100).reduce<string>((result, item) => {
    const { value } = object({ value: item })
    return props.types.includes(String(value.type)) && typeof value.text === 'string'
      ? [result, value.text.slice(0, 42_000)].filter(Boolean).join('\n').slice(0, 42_000)
      : result
  }, '')
  return { text: text || undefined }
}

export function commandInstalled(props: { name: string; application?: string }): {
  installed: boolean
} {
  return {
    installed:
      Boolean(
        props.application &&
        process.platform === 'darwin' &&
        existsSync(join('/Applications', props.application)),
      ) ||
      (process.env.PATH ?? '')
        .split(delimiter)
        .filter(Boolean)
        .some((segment) =>
          existsSync(
            join(segment, props.name + (process.platform === 'win32' ? '.exe' : '')),
          ),
        ),
  }
}

export function vscodeExtension(props: { prefix: string }): { installed: boolean } {
  return {
    installed: [
      '.vscode',
      '.vscode-insiders',
      '.vscode-server',
      '.vscode-server-insiders',
    ].some((directory) => {
      try {
        return readdirSync(join(homedir(), directory, 'extensions')).some((entry) =>
          entry.startsWith(`${props.prefix}-`),
        )
      } catch {
        return false
      }
    }),
  }
}

export function homePath(props: { value?: string; fallback: string }): { path: string } {
  const value = props.value || props.fallback
  return {
    path: resolve(value.startsWith('~/') ? join(homedir(), value.slice(2)) : value),
  }
}
