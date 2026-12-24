import { type Hooks, exists, sameLock, execFileAsync } from '../hostState/hostState'
import { type UpdateLogger, runLogged } from '../../hostUpdateLog/hostUpdateLog'
import path from 'node:path'
import { rm, readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'

export const projectWheelEntry = 'src/modules/projectWheel/ui/projectWheel.html'

/** Present in every checkout that has a phone build (`--mode phone`). */
export const phoneAppEntry = 'src/modules/phoneAccess/ui/public/manifest.webmanifest'

/**
 * Gives `target` a node_modules: a copy-on-write clone from the first candidate
 * whose package-lock.json matches, else a clean `npm ci`.
 */
export async function installDependencies(props: {
  target: string
  candidates: string[]
  install?: Hooks['install']
  log?: UpdateLogger
}): Promise<{ reusedFrom: string | null }> {
  for (const candidate of props.candidates) {
    if (!(await exists(path.join(candidate, 'node_modules')))) continue
    if (!(await sameLock(candidate, props.target))) continue
    const args =
      process.platform === 'darwin'
        ? [
            '-cR',
            path.join(candidate, 'node_modules'),
            path.join(props.target, 'node_modules'),
          ]
        : [
            '-a',
            '--reflink=auto',
            path.join(candidate, 'node_modules'),
            path.join(props.target, 'node_modules'),
          ]
    try {
      props.log?.(`Reusing dependencies from ${candidate}`)
      await execFileAsync('cp', args, { maxBuffer: 10 * 1024 * 1024 })
      return { reusedFrom: candidate }
    } catch {
      await rm(path.join(props.target, 'node_modules'), { recursive: true, force: true })
    }
  }
  props.log?.('Installing dependencies with npm ci')
  await (props.install ?? npmCi)({ path: props.target, log: props.log })
  return { reusedFrom: null }
}

async function npmCi(props: { path: string; log?: UpdateLogger }): Promise<void> {
  await runLogged({
    command: 'npm',
    args: ['ci', '--no-audit', '--no-fund'],
    cwd: props.path,
    log: props.log,
  })
}

export async function buildDesktopRenderer(props: {
  path: string
  log?: UpdateLogger
}): Promise<void> {
  await runLogged({
    command: process.execPath,
    args: [
      path.join(props.path, 'node_modules/vite/bin/vite.js'),
      'build',
      '--mode',
      'desktop-renderer',
    ],
    cwd: props.path,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    log: props.log,
  })
  // The Project Wheel overlay is its own small page, loaded from a file.
  if (existsSync(path.join(props.path, projectWheelEntry)))
    await runLogged({
      command: process.execPath,
      args: [
        path.join(props.path, 'node_modules/vite/bin/vite.js'),
        'build',
        '--mode',
        'project-wheel',
      ],
      cwd: props.path,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      log: props.log,
    })
  // The phone app is served by the phone gateway, not by a project server.
  if (existsSync(path.join(props.path, phoneAppEntry)))
    await runLogged({
      command: process.execPath,
      args: [
        path.join(props.path, 'node_modules/vite/bin/vite.js'),
        'build',
        '--mode',
        'phone',
      ],
      cwd: props.path,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      log: props.log,
    })
}

export async function ensureDesktopRenderer(props: {
  path: string
  log?: UpdateLogger
}): Promise<void> {
  if (existsSync(path.join(props.path, 'desktop/.build/renderer/index.html'))) return
  const manifestFile = path.join(props.path, 'package.json')
  if (!existsSync(manifestFile)) return
  const manifest = JSON.parse(await readFile(manifestFile, 'utf8'))
  if (manifest.scripts?.['build:desktop-renderer']) {
    props.log?.('Building the renderer')
    await buildDesktopRenderer(props)
  }
}

/** Builds the desktop host and static renderer in the snapshot. */
export async function buildDesktop(props: {
  path: string
  log?: UpdateLogger
}): Promise<void> {
  const { build } = await import('esbuild')
  const browserMcpEntry = path.join(props.path, 'src/mcp/browserServer.ts')
  const handoffMcpEntry = path.join(props.path, 'src/mcp/handoffServer.ts')
  const gmailMcpEntry = path.join(props.path, 'src/mcp/gmailServer.ts')
  const hqMcpEntry = path.join(props.path, 'src/mcp/hqServer.ts')
  const guideMcpEntry = path.join(props.path, 'src/mcp/guideServer.ts')
  const projectWheelPreloadEntry = path.join(
    props.path,
    'desktop/projectWheel/projectWheelPreload.ts',
  )
  await ensureDesktopRenderer(props)
  props.log?.('Bundling the desktop host')
  await build({
    absWorkingDir: props.path,
    entryPoints: {
      main: 'desktop/main.ts',
      preload: 'desktop/preload.ts',
      notificationWorker: 'desktop/notifications/notificationWorker.ts',
      ...(existsSync(browserMcpEntry) ? { browserMcp: 'src/mcp/browserServer.ts' } : {}),
      ...(existsSync(handoffMcpEntry) ? { handoffMcp: 'src/mcp/handoffServer.ts' } : {}),
      ...(existsSync(gmailMcpEntry) ? { gmailMcp: 'src/mcp/gmailServer.ts' } : {}),
      ...(existsSync(hqMcpEntry) ? { hqMcp: 'src/mcp/hqServer.ts' } : {}),
      ...(existsSync(guideMcpEntry) ? { guideMcp: 'src/mcp/guideServer.ts' } : {}),
      ...(existsSync(projectWheelPreloadEntry)
        ? { projectWheelPreload: 'desktop/projectWheel/projectWheelPreload.ts' }
        : {}),
    },
    outdir: 'desktop/.build',
    outExtension: { '.js': '.cjs' },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    // main.ts bundles this module, which loads esbuild lazily; bundling esbuild
    // itself breaks its binary lookup at runtime.
    external: ['electron', 'esbuild'],
    logLevel: 'silent',
  })
}
