import { realpath } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep } from 'node:path'

import type { ProjectConfigDiagnostic } from '../../../../schemas/projectConfig.schema'
import { ERROR_CODES, FeatureManagerError } from '../../../errors/FeatureManagerError'
import { readProjectConfig } from '../../projectConfig/projectConfig'

const RESERVED_SEGMENTS = new Set(['.git', '.feature-manager'])

const toPosix = (path: string): string => path.split(sep).join('/')

const configError = (props: {
  message: string
  file: string
}): ProjectConfigDiagnostic => ({
  code: 'FM105',
  message: props.message,
  file: props.file,
})

const invalidPath = (props: {
  file: string | null
  message: string
}): FeatureManagerError =>
  new FeatureManagerError({
    code: ERROR_CODES.validationFailed,
    message: `Invalid features.path in ${props.file ?? 'agent-center.config.ts'}: ${props.message}`,
    details: {
      diagnostics: [
        configError({
          message: props.message,
          file: props.file ?? 'agent-center.config.ts',
        }),
      ],
    },
  })

/**
 * Resolve the configured feature directory. Relative paths always resolve from
 * the project root, not from the config file's directory, and the result must
 * stay inside the repository.
 */
export async function resolveFeaturesRoot(props: {
  root: string
  refresh?: boolean
}): Promise<{ root: string; featuresRoot: string; featuresPath: string }> {
  const projectRoot = await realpath(props.root).catch(() => resolve(props.root))
  const result = await readProjectConfig({
    root: projectRoot,
    ...(props.refresh ? { refresh: true } : {}),
  })
  if (result.diagnostics.length > 0) {
    throw new FeatureManagerError({
      code: ERROR_CODES.validationFailed,
      message: `Could not read ${result.file ?? 'agent-center.config.ts'}: ${result.diagnostics[0]!.message}`,
      details: { diagnostics: result.diagnostics },
    })
  }

  const configured = result.config.features?.path?.trim() || 'features'
  const normalized = configured.replaceAll('\\', '/')
  if (
    !normalized ||
    normalized.startsWith('/') ||
    /^[A-Za-z]:/.test(normalized) ||
    isAbsolute(normalized)
  )
    throw invalidPath({
      file: result.file,
      message: 'Use a relative folder inside the project.',
    })

  const segments = normalized.split('/')
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..'))
    throw invalidPath({
      file: result.file,
      message: 'Use a relative folder without empty, "." or ".." segments.',
    })
  const reserved = segments.find((segment) => RESERVED_SEGMENTS.has(segment))
  if (reserved)
    throw invalidPath({
      file: result.file,
      message: `Do not store features under ${reserved}.`,
    })

  const lexical = resolve(projectRoot, normalized)
  const lexicalRelative = relative(projectRoot, lexical)
  if (
    !lexicalRelative ||
    lexicalRelative.startsWith('..') ||
    isAbsolute(lexicalRelative)
  )
    throw invalidPath({
      file: result.file,
      message: 'The folder must stay inside the project.',
    })

  const existing = await realpath(lexical).catch(() => null)
  const featuresRoot = existing ?? lexical
  if (existing) {
    const existingRelative = relative(projectRoot, existing)
    if (
      !existingRelative ||
      existingRelative.startsWith('..') ||
      isAbsolute(existingRelative)
    )
      throw invalidPath({
        file: result.file,
        message: 'The folder resolves outside the project.',
      })
  }

  return {
    root: projectRoot,
    featuresRoot,
    featuresPath: toPosix(relative(projectRoot, featuresRoot)),
  }
}
