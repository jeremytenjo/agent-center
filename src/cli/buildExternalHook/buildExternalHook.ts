import { randomUUID } from 'node:crypto'
import { mkdir, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assertOutsideRepository } from '../../core/database/resolveDatabasePath/resolveDatabasePath'

export async function buildExternalHook(props: { file: string; root?: string }) {
  assertOutsideRepository({ target: props.file, repositoryRoot: props.root })
  const { build } = await import('esbuild')
  const { outputFiles } = await build({
    entryPoints: {
      'external-hook': fileURLToPath(
        new URL('../externalHook/externalHook.ts', import.meta.url),
      ),
    },
    outdir: dirname(props.file),
    platform: 'node',
    target: 'node22',
    format: 'esm',
    bundle: true,
    splitting: true,
    outExtension: { '.js': '.mjs' },
    chunkNames: 'chunk-[hash]',
    banner: {
      // The lazy worktree parser includes TypeScript's CommonJS runtime.
      js: `import { createRequire as createHookRequire } from 'node:module';
const require = createHookRequire(import.meta.url);
const __filename = import.meta.filename;
const __dirname = import.meta.dirname;`,
    },
    write: false,
  })
  // Publish lazily loaded chunks before switching the entry point. A running
  // hook can still load a chunk referenced by its previous entry point.
  await mkdir(dirname(props.file), { recursive: true, mode: 0o700 })
  const entry = outputFiles.find((file) => file.path === props.file)
  if (!entry) throw new Error('External hook compilation did not produce an entry point.')
  const files = [...outputFiles.filter((file) => file !== entry), entry]
  for (const file of files) {
    const temp = `${file.path}.${randomUUID()}.tmp`
    assertOutsideRepository({ target: file.path, repositoryRoot: props.root })
    try {
      await writeFile(temp, file.contents, { flag: 'wx', mode: 0o600 })
      await rename(temp, file.path)
    } finally {
      await unlink(temp).catch(() => undefined)
    }
  }
  return { file: props.file }
}
