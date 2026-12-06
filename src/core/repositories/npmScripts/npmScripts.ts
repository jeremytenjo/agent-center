import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

type NpmScript = { name: string; command: string }

function readScripts(packageJson: unknown): NpmScript[] {
  if (!packageJson || typeof packageJson !== 'object') return []
  const scripts = (packageJson as { scripts?: unknown }).scripts
  if (!scripts || typeof scripts !== 'object' || Array.isArray(scripts)) return []
  return Object.entries(scripts)
    .flatMap(([name, command]) =>
      typeof command === 'string' ? [{ name, command }] : [],
    )
    .sort((left, right) => left.name.localeCompare(right.name))
}

/**
 * Reads the scripts block from the project's package.json. `hasPackageJson` is
 * false only when the file is missing, so a project without one is not asked
 * for a dev script.
 */
export async function readNpmScripts(props: {
  root: string
}): Promise<{ hasPackageJson: boolean; scripts: NpmScript[] }> {
  let text: string
  try {
    text = await readFile(join(props.root, 'package.json'), 'utf8')
  } catch {
    return { hasPackageJson: false, scripts: [] }
  }
  try {
    return { hasPackageJson: true, scripts: readScripts(JSON.parse(text)) }
  } catch {
    return { hasPackageJson: true, scripts: [] }
  }
}
