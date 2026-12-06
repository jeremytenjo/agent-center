import { randomUUID } from 'node:crypto'
import {
  constants,
  closeSync,
  fstatSync,
  fsyncSync,
  linkSync,
  lstatSync,
  openSync,
  readSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import {
  AgentCenterError,
  ERROR_CODES,
  type ErrorCode,
} from '../../../../../../core/errors/AgentCenterError'

export function contentError(props: { message: string; code?: ErrorCode }): never {
  throw new AgentCenterError({
    code: props.code ?? ERROR_CODES.validationFailed,
    message: props.message,
  })
}

export function readContentFile(props: { path: string; limit: number; prefix?: number }) {
  const info = lstatSync(props.path, { throwIfNoEntry: false })
  if (!info?.isFile() || info.nlink !== 1)
    contentError({ message: 'Use a regular file without hard links.' })
  if (info.size > props.limit)
    contentError({ message: `File exceeds the ${props.limit} byte limit.` })
  const descriptor = openSync(
    props.path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  )
  try {
    const opened = fstatSync(descriptor)
    if (
      !opened.isFile() ||
      opened.nlink !== 1 ||
      opened.ino !== info.ino ||
      opened.dev !== info.dev ||
      opened.size > props.limit
    )
      contentError({
        message: 'File changed while opening it. Retry after the edit finishes.',
        code: ERROR_CODES.conflict,
      })
    const bytes = Buffer.allocUnsafe(Math.min(opened.size, props.prefix ?? opened.size))
    let offset = 0
    while (offset < bytes.length) {
      const read = readSync(descriptor, bytes, offset, bytes.length - offset, offset)
      if (!read) break
      offset += read
    }
    const after = fstatSync(descriptor)
    if (
      offset !== bytes.length ||
      after.size !== opened.size ||
      after.mtimeMs !== opened.mtimeMs ||
      after.ctimeMs !== opened.ctimeMs
    )
      contentError({
        message: 'File changed while reading it. Reload and retry.',
        code: ERROR_CODES.conflict,
      })
    return { bytes }
  } finally {
    closeSync(descriptor)
  }
}

export function replaceContentFile(props: {
  path: string
  bytes: string | Buffer
  check: () => void
  exclusive?: boolean
}) {
  const temporary = join(dirname(props.path), '.ac-write-' + randomUUID())
  const descriptor = openSync(temporary, 'wx')
  try {
    try {
      writeFileSync(descriptor, props.bytes)
      fsyncSync(descriptor)
    } finally {
      closeSync(descriptor)
    }
    props.check()
    if (props.exclusive) {
      try {
        linkSync(temporary, props.path)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
        contentError({
          message: 'Destination already exists. Choose a different name.',
          code: ERROR_CODES.conflict,
        })
      }
    } else renameSync(temporary, props.path)
  } finally {
    rmSync(temporary, { force: true })
  }
}
