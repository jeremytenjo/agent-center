import { build } from 'esbuild'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
const require = createRequire(import.meta.url)
const __dirname = path.dirname(fileURLToPath(import.meta.url))
import { spawn, execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import path from 'node:path'
const electron = require('electron')
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE

await build({
  entryPoints: ['desktop/main.ts', 'desktop/preload.ts'],
  outdir: 'desktop/.build',
  outExtension: { '.js': '.cjs' },
  bundle: true,
  platform: 'node',
  format: 'cjs',
  external: ['electron'],
})

let executable: string = electron
if (process.platform === 'darwin') {
  // The Dock reads its label from the app bundle, not Electron's app.setName().
  const sourceBundle = electron.slice(0, electron.indexOf('.app/') + 4)
  const cache = path.join(
    __dirname,
    '..',
    'node_modules',
    '.cache',
    'agent-center-electron',
    require('electron/package.json').version,
  )
  const bundle = path.join(cache, 'Agent Center.app')
  if (!existsSync(bundle)) {
    mkdirSync(cache, { recursive: true })
    try {
      cpSync(sourceBundle, bundle, { recursive: true, verbatimSymlinks: true })
      const plist = path.join(bundle, 'Contents', 'Info.plist')
      execFileSync('/usr/libexec/PlistBuddy', [
        '-c',
        'Set :CFBundleName Agent Center',
        plist,
      ])
      execFileSync('/usr/libexec/PlistBuddy', [
        '-c',
        'Set :CFBundleDisplayName Agent Center',
        plist,
      ])
      execFileSync('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', bundle], {
        stdio: 'inherit',
      })
    } catch (error) {
      rmSync(bundle, { recursive: true, force: true })
      throw error
    }
  }
  executable = path.join(bundle, 'Contents', 'MacOS', 'Electron')
}
const child = spawn(executable, ['.', ...process.argv.slice(2)], {
  cwd: path.resolve(__dirname, '..'),
  stdio: 'inherit',
  env,
})
child.on('exit', (code) => {
  process.exitCode = code ?? 1
})
