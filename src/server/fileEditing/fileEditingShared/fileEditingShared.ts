import { realpathSync } from 'node:fs'
import { resolve } from 'node:path'

export type Diagnostic = {
  from: number
  to: number
  severity: 'error' | 'warning'
  message: string
  source: string
}

export function lineStarts(text: string): number[] {
  const lines = text.split('\n')
  const starts: number[] = []
  let offset = 0
  lines.forEach((line) => {
    starts.push(offset)
    offset += line.length + 1
  })
  return starts
}

export function realPathOrSelf(value: string): string {
  try {
    return realpathSync(value)
  } catch {
    return resolve(value)
  }
}
