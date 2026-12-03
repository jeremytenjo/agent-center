import { spawn } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync, statfsSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const temp = tmpdir()
const minimum = 2 * 1024 ** 3
for (const directory of new Set([temp, process.cwd()])) {
  const space = statfsSync(directory)
  const available = space.bavail * space.bsize
  if (available < minimum || (space.files > 0 && space.ffree < 10_000)) {
    console.error(
      `Verification needs 2 GiB and 10,000 free file entries on ${directory}. ` +
        `Available: ${(available / 1024 ** 3).toFixed(2)} GiB, ${space.ffree} file entries. ` +
        'Free space or point TMPDIR at a volume with capacity and retry.',
    )
    process.exit(1)
  }
}

// Scope ordinary fixture directories and tool caches to this run. Cleanup only
// targets the directory this process created, including after test failures.
const directory = mkdtempSync(join(temp, 'ac-verification-'))
// macOS Unix-domain sockets allow only a short pathname. Preserve a caller's
// TMPDIR volume, and give runtime sockets a short path into the same run root.
let alias
try {
  alias = process.platform === 'darwin' ? mkdtempSync('/tmp/acv-') : undefined
  const fixtureTemp = alias ? join(alias, 't') : directory
  if (alias) symlinkSync(directory, fixtureTemp, 'dir')
  const files = readdirSync('tests')
    .filter((name) => name.endsWith('.test.ts'))
    .sort()
  const child = spawn(
    process.execPath,
    [
      '--import',
      'tsx',
      '--import',
      './tests/setupTestEnv.ts',
      '--test',
      ...process.argv.slice(2),
      ...files.map((name) => join('tests', name)),
    ],
    {
      stdio: 'inherit',
      env: {
        ...process.env,
        TMPDIR: fixtureTemp,
        TMP: fixtureTemp,
        TEMP: fixtureTemp,
        NODE_COMPILE_CACHE: join(directory, 'node-compile-cache'),
      },
    },
  )
  const forward = (signal) => child.kill(signal)
  process.on('SIGINT', forward)
  process.on('SIGTERM', forward)
  try {
    process.exitCode = await new Promise((resolve, reject) => {
      child.once('error', reject)
      child.once('close', (code) => resolve(code ?? 1))
    })
  } finally {
    process.off('SIGINT', forward)
    process.off('SIGTERM', forward)
  }
} finally {
  if (alias) rmSync(alias, { recursive: true, force: true })
  rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
}
