import { existsSync, realpathSync, statSync } from 'node:fs'
import { extname, isAbsolute, normalize, relative, resolve, sep } from 'node:path'

/**
 * Security and validation helpers for untrusted implementation-report artifact
 * references (file paths, screenshot paths, preview URLs, and Git SHAs).
 */

export type SafeFileResolution =
  | {
      ok: true
      relativePath: string
      absolutePath: string
      exists: boolean
      isFile: boolean
    }
  | {
      ok: false
      reason: 'invalid_path' | 'outside_workspace' | 'symlink_escape'
      message: string
    }

const IMAGE_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.bmp',
  '.ico',
  '.avif',
])

const SAFE_PREVIEW_MIMES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.avif': 'image/avif',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.log': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.csv': 'text/plain; charset=utf-8',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
}

export function isImagePath(props: { path: string }): boolean {
  return IMAGE_EXTENSIONS.has(extname(props.path).toLowerCase())
}

export function safeArtifactMime(props: { path: string }): {
  mime: string
  inlineSafe: boolean
} {
  const ext = extname(props.path).toLowerCase()
  const mime = SAFE_PREVIEW_MIMES[ext]
  if (mime) return { mime, inlineSafe: true }
  // Never serve HTML, SVG, JS, or unknown executable types inline.
  return { mime: 'application/octet-stream', inlineSafe: false }
}

/**
 * Resolves an untrusted relative file path inside a workspace root, rejecting
 * absolute paths, traversal segments, null bytes, and symlinks that escape the
 * canonical workspace directory.
 */
export function resolveSafeWorkspaceFile(props: {
  workspaceDir: string
  rawPath: string
}): SafeFileResolution {
  const trimmed = props.rawPath.trim()
  if (
    !trimmed ||
    trimmed.includes('\0') ||
    trimmed.startsWith('~') ||
    /^[A-Za-z]:[\\/]/.test(trimmed) ||
    isAbsolute(trimmed)
  ) {
    return {
      ok: false,
      reason: 'invalid_path',
      message: 'Artifact path must be a relative path inside the workspace.',
    }
  }

  let canonicalRoot: string
  try {
    canonicalRoot = realpathSync(props.workspaceDir)
  } catch {
    canonicalRoot = resolve(props.workspaceDir)
  }

  const normalized = normalize(trimmed).replaceAll('\\', '/')
  if (
    normalized === '.' ||
    normalized === '..' ||
    normalized.startsWith('../') ||
    normalized.includes('/../')
  ) {
    return {
      ok: false,
      reason: 'outside_workspace',
      message: 'Artifact path escapes the implementation workspace.',
    }
  }

  const candidate = resolve(canonicalRoot, normalized)
  const rel = relative(canonicalRoot, candidate)
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
    return {
      ok: false,
      reason: 'outside_workspace',
      message: 'Artifact path escapes the implementation workspace.',
    }
  }

  if (!existsSync(candidate)) {
    return {
      ok: true,
      relativePath: rel.split(sep).join('/'),
      absolutePath: candidate,
      exists: false,
      isFile: false,
    }
  }

  let canonicalTarget: string
  try {
    canonicalTarget = realpathSync(candidate)
  } catch {
    return {
      ok: false,
      reason: 'symlink_escape',
      message: 'Artifact path could not be resolved safely inside the workspace.',
    }
  }

  const realRel = relative(canonicalRoot, canonicalTarget)
  if (!realRel || realRel.startsWith('..') || isAbsolute(realRel)) {
    return {
      ok: false,
      reason: 'symlink_escape',
      message: 'Artifact symlink points outside the implementation workspace.',
    }
  }

  const isFile = (() => {
    try {
      return statSync(canonicalTarget).isFile()
    } catch {
      return false
    }
  })()

  return {
    ok: true,
    relativePath: rel.split(sep).join('/'),
    absolutePath: canonicalTarget,
    exists: true,
    isFile,
  }
}

export type PreviewUrlValidation =
  | { ok: true; url: string; local: boolean; hostname: string }
  | { ok: false; reason: string }

/** Validates an untrusted preview URL, allowing only http/https schemes. */
export function validatePreviewUrl(props: { raw: string }): PreviewUrlValidation {
  const trimmed = props.raw.trim()
  if (!trimmed || trimmed.length > 2_000)
    return { ok: false, reason: 'URL is empty or too long.' }
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return { ok: false, reason: 'Not a valid URL.' }
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      ok: false,
      reason: `Unsupported URL scheme "${parsed.protocol}" is blocked.`,
    }
  }
  const host = parsed.hostname.toLowerCase()
  const local =
    host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]'
  return { ok: true, url: parsed.toString(), local, hostname: parsed.hostname }
}

/** Counts added and removed hunk lines from a unified diff without inventing counts. */
export function parseDiffLineCounts(props: { diff: string | undefined }): {
  addedLines: number | null
  removedLines: number | null
} {
  if (!props.diff) return { addedLines: null, removedLines: null }
  const lines = props.diff.split('\n')
  let sawHunk = false
  let added = 0
  let removed = 0
  lines.forEach((line) => {
    if (line.startsWith('@@')) {
      sawHunk = true
      return
    }
    if (!sawHunk) return
    if (line.startsWith('+') && !line.startsWith('+++')) added += 1
    else if (line.startsWith('-') && !line.startsWith('---')) removed += 1
  })
  return sawHunk
    ? { addedLines: added, removedLines: removed }
    : { addedLines: null, removedLines: null }
}
