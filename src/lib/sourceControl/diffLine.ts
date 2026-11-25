/** The new-file line of the first added or removed line in a unified diff. */
export function firstChangedLine(diff: string): number | undefined {
  let newLine: number | undefined
  for (const line of diff.split('\n')) {
    if (line.startsWith('@@')) {
      const match = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line)
      if (!match) return undefined
      newLine = Number(match[1])
      continue
    }
    if (newLine === undefined) continue
    if (line.startsWith('+')) return newLine
    if (line.startsWith('-')) return newLine
    if (line.startsWith(' ')) newLine += 1
  }
  return undefined
}
