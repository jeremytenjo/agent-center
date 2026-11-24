import { createHash } from 'node:crypto'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const PACKAGE_NAME = '@feature-manager/schemas'
const MODULE_SPECIFIER = '@feature-manager/schemas/define'
const STAMP_FILE = '.agent-center.json'
const COPIED_FILES = ['package.json', 'define.d.ts', 'define.js', 'README.md']

export type ProjectSchemaPackageStatus = 'installed' | 'current' | 'skipped'

export type ProjectSchemaPackageResult = {
  schemaPackage: {
    status: ProjectSchemaPackageStatus
    reason: null | 'no-config' | 'not-referenced' | 'source-missing' | 'existing-package'
    target: string
  }
}

type SchemaPackageSource = {
  version: string
  hash: string
  files: { name: string; text: string }[]
}

/** Read the app-owned package that projects import and stamp it with a content hash. */
async function readSchemaPackageSource(props: {
  directory: string
}): Promise<SchemaPackageSource | null> {
  const contents = await Promise.all(
    COPIED_FILES.map(async (name) => {
      const text = await readFile(join(props.directory, name), 'utf8').catch(() => null)
      return text === null ? null : { name, text }
    }),
  )
  const files = contents.filter(
    (file): file is { name: string; text: string } => file !== null,
  )
  if (files.length !== COPIED_FILES.length) return null
  let manifest: { version?: unknown }
  try {
    manifest = JSON.parse(files.find((file) => file.name === 'package.json')!.text)
  } catch {
    return null
  }
  if (typeof manifest.version !== 'string') return null
  return {
    version: manifest.version,
    hash: hashFiles({ files }),
    files,
  }
}

function hashFiles(props: { files: { name: string; text: string }[] }): string {
  const hash = createHash('sha256')
  props.files.forEach((file) => {
    hash.update(`${file.name}\0${file.text}\0`)
  })
  return hash.digest('hex')
}

/** Hash the installed copy so a partially deleted or edited copy is repaired. */
async function readInstalledFiles(props: {
  directory: string
}): Promise<{ name: string; text: string }[] | null> {
  const contents = await Promise.all(
    COPIED_FILES.map(async (name) => {
      const text = await readFile(join(props.directory, name), 'utf8').catch(() => null)
      return text === null ? null : { name, text }
    }),
  )
  return contents.every((file) => file !== null)
    ? (contents as { name: string; text: string }[])
    : null
}

async function readStamp(props: { file: string }): Promise<{
  version?: unknown
  hash?: unknown
} | null> {
  const text = await readFile(props.file, 'utf8').catch(() => null)
  if (text === null) return null
  try {
    return JSON.parse(text) as { version?: unknown; hash?: unknown }
  } catch {
    return null
  }
}

/**
 * Install the app-owned `@feature-manager/schemas` types into the project.
 *
 * Agent Center statically parses project configs, so the module only has to
 * exist for TypeScript, editors, and the in-app diagnostics. The install is
 * opt-in: it runs only when the project's `agent-center.config.ts` imports the
 * helper. A package installed from a registry is never overwritten.
 */
export async function ensureProjectSchemaPackage(props: {
  root: string
  configFile: string | null
  featuresDirectory?: string | null
  sourceDirectory: string
}): Promise<ProjectSchemaPackageResult> {
  const target = join(props.root, 'node_modules', PACKAGE_NAME)
  if (!props.configFile)
    return {
      schemaPackage: { status: 'skipped', reason: 'no-config', target },
    }

  const configSource = await readFile(props.configFile, 'utf8').catch(() => null)
  const referenced =
    configSource !== null &&
    (configSource.includes(`'${MODULE_SPECIFIER}'`) ||
      configSource.includes(`"${MODULE_SPECIFIER}"`))
  const featuresDirectory = props.featuresDirectory
    ? await stat(props.featuresDirectory).catch(() => null)
    : null
  if (!referenced && !featuresDirectory?.isDirectory())
    return {
      schemaPackage: { status: 'skipped', reason: 'not-referenced', target },
    }

  const source = await readSchemaPackageSource({ directory: props.sourceDirectory })
  if (!source)
    return {
      schemaPackage: { status: 'skipped', reason: 'source-missing', target },
    }

  const existing = await stat(target).catch(() => null)
  const stamp = existing ? await readStamp({ file: join(target, STAMP_FILE) }) : null
  if (existing && !stamp)
    return {
      schemaPackage: { status: 'skipped', reason: 'existing-package', target },
    }
  if (stamp?.hash === source.hash && stamp?.version === source.version) {
    const installed = await readInstalledFiles({ directory: target })
    if (installed && hashFiles({ files: installed }) === stamp.hash)
      return {
        schemaPackage: { status: 'current', reason: null, target },
      }
  }

  await mkdir(target, { recursive: true })
  await Promise.all(
    source.files.map((file) => writeFile(join(target, file.name), file.text, 'utf8')),
  )
  await writeFile(
    join(target, STAMP_FILE),
    `${JSON.stringify({ version: source.version, hash: source.hash }, null, 2)}\n`,
    'utf8',
  )
  return { schemaPackage: { status: 'installed', reason: null, target } }
}
