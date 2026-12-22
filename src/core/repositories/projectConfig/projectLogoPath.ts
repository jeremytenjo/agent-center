import { realpath, stat } from 'node:fs/promises'
import { isAbsolute, relative, resolve } from 'node:path'

import { getProjectMedia } from '../../../utils/project/projectMedia/projectMedia'

export function normalizeProjectLogoPath(logoPath: string): string {
  return logoPath.trim().replace(/\\/g, '/')
}

export function assertRelativeProjectLogoPath(logoPath: string): string {
  const value = normalizeProjectLogoPath(logoPath)
  if (!value || value.includes('\0') || isAbsolute(value) || value.startsWith('/')) {
    throw new Error('Choose an image inside the project.')
  }
  const parts = value.split('/')
  if (
    parts.some(
      (part) =>
        !part ||
        part === '.' ||
        part === '..' ||
        part === '.git' ||
        part === '.agent-center' ||
        part === 'node_modules',
    )
  ) {
    throw new Error('Choose an image inside the project.')
  }
  if (getProjectMedia({ path: value }).media?.kind !== 'image') {
    throw new Error('Choose a PNG, ICO, JPG, WebP, or SVG image.')
  }
  return value
}

export async function assertProjectLogoReadable(props: {
  root: string
  logoPath: string
}): Promise<string> {
  const logoPath = assertRelativeProjectLogoPath(props.logoPath)
  const absolute = resolve(props.root, logoPath)
  const root = await realpath(props.root).catch(() => resolve(props.root))
  const info = await stat(absolute).catch(() => null)
  if (!info?.isFile()) throw new Error('The selected project image could not be read.')
  const file = await realpath(absolute).catch(() => null)
  if (!file) throw new Error('The selected project image could not be read.')
  const relativePath = relative(root, file)
  if (!relativePath || relativePath.startsWith('..') || isAbsolute(relativePath)) {
    throw new Error('Choose an image inside the project.')
  }
  if (info.size > 1024 * 1024) {
    throw new Error('The selected project image must be 1 MB or smaller.')
  }
  return logoPath
}
