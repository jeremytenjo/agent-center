export type TerminalFileLinkMatch = {
  /** 1-based start column on the terminal line (xterm IBufferRange). */
  startX: number
  /** 1-based end column on the terminal line (inclusive). */
  endX: number
  raw: string
  path: string
  line?: number
  column?: number
}

// Matches file:// URLs, absolute paths, or relative paths with a file extension,
// plus optional :line, :line:col, or (line,col) suffixes.
const FILE_LINK_PATTERN =
  /(?:file:\/\/\/[^\s:'"<>()[\]]+|(?:(?:\.\.?\/|\/|[A-Za-z0-9_@.-]+\/)[A-Za-z0-9_@.+~/-]*\.[A-Za-z0-9]{1,10}))(?::(\d+)(?::(\d+))?|\((\d+),(\d+)\))?/g

function stripPrefix(props: { path: string; rootPath?: string }): string {
  let value = props.path
  if (value.startsWith('file://')) {
    try {
      value = decodeURIComponent(value.slice('file://'.length))
    } catch {
      value = value.slice('file://'.length)
    }
  }
  if (props.rootPath) {
    const normalizedRoot = props.rootPath.replace(/\/+$/, '')
    if (value.startsWith(`${normalizedRoot}/`))
      value = value.slice(normalizedRoot.length + 1)
  }
  return value.replace(/^\.\//, '')
}

export function findTerminalFileLinks(props: {
  lineText: string
  rootPath?: string
}): TerminalFileLinkMatch[] {
  const matches: TerminalFileLinkMatch[] = []
  FILE_LINK_PATTERN.lastIndex = 0
  let match = FILE_LINK_PATTERN.exec(props.lineText)
  while (match) {
    const raw = match[0]
    const startIndex = match.index
    // Skip URLs like https://example.com/path/file.ts
    const before = props.lineText.slice(Math.max(0, startIndex - 8), startIndex)
    if (/(?:https?|wss?):\/\/$/i.test(before) || before.endsWith('://')) {
      match = FILE_LINK_PATTERN.exec(props.lineText)
      continue
    }
    const lineText = match[1] ?? match[3]
    const colText = match[2] ?? match[4]
    const pathEnd =
      lineText !== undefined
        ? raw.indexOf(match[1] !== undefined ? `:${lineText}` : `(${lineText}`)
        : raw.length
    const rawPath = raw.slice(0, pathEnd)
    const path = stripPrefix({ path: rawPath, rootPath: props.rootPath })
    if (path && !path.startsWith('/')) {
      matches.push({
        startX: startIndex + 1,
        endX: startIndex + raw.length,
        raw,
        path,
        ...(lineText ? { line: Number(lineText) } : {}),
        ...(colText ? { column: Number(colText) } : {}),
      })
    }
    match = FILE_LINK_PATTERN.exec(props.lineText)
  }
  return matches
}
