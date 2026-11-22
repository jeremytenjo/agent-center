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

/** Reads the scripts block from the project's package.json. */
export async function readNpmScripts(props: {
  root: string
}): Promise<{ scripts: NpmScript[] }> {
  try {
    return {
      scripts: readScripts(
        JSON.parse(await readFile(join(props.root, 'package.json'), 'utf8')),
      ),
    }
  } catch {
    return { scripts: [] }
  }
}
