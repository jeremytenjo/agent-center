import { projectDataDirectory } from '../../core/storage/projectDataDirectory/projectDataDirectory'
import { watch, type FSWatcher } from 'node:fs'
import { realpath, stat } from 'node:fs/promises'
import { resolve, sep } from 'node:path'
import type { ViteDevServer } from 'vite'
import { resolveFeaturesRoot } from '../../core/repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import {
  clearProjectConfigCache,
  readProjectConfig,
} from '../../core/repositories/projectConfig/projectConfig'
import { ensureProjectSchemaPackage } from '../../core/repositories/projectSchemaPackage/projectSchemaPackage'

type Watching = {
  root: string
  schemasPackageDirectory: string
  scheduleBroadcast: (path: string) => void
  activityChanged: (path: string) => void
}

/**
 * In a preview build, installs the schema package and watches the features
 * directory with `fs.watch`. Resolves to no watcher when the server closed
 * first or there is no features directory.
 */
export async function watchPreviewFeatures(
  props: Watching & { isClosed: () => boolean },
): Promise<{ watcher: FSWatcher | null }> {
  const resolved = await resolveFeaturesRoot({ root: props.root }).catch(() => null)
  if (props.isClosed() || !resolved) return { watcher: null }
  const config = await readProjectConfig({ root: props.root }).catch(() => null)
  await ensureProjectSchemaPackage({
    root: props.root,
    configFile: config?.file ? resolve(props.root, config.file) : null,
    featuresDirectory: resolved.featuresRoot,
    sourceDirectory: props.schemasPackageDirectory,
  }).catch(() => null)
  const info = await stat(resolved.featuresRoot).catch(() => null)
  if (props.isClosed() || !info?.isDirectory()) return { watcher: null }
  const watcher = watch(
    resolved.featuresRoot,
    { recursive: true },
    (_event, filename) => {
      if (!filename) return
      props.scheduleBroadcast(filename)
      props.activityChanged(resolve(resolved.featuresRoot, filename))
    },
  )
  watcher.on('error', () => undefined)
  return { watcher }
}

/**
 * In the dev server, installs the schema package and adds conversations, the
 * features directory and the config file to Vite's watcher: feature and
 * config changes are broadcast, and conversation and feature files feed
 * activity reconciliation.
 */
export async function watchDevServerFeatures(
  props: Watching & { watcher: ViteDevServer['watcher'] },
): Promise<void> {
  const { root } = props
  const resolved = await resolveFeaturesRoot({ root }).catch(() => null)
  const featuresRoot = resolved?.featuresRoot
  const config = await readProjectConfig({ root }).catch(() => null)
  const configFile = config?.file
  const configPath = configFile
    ? await realpath(resolve(root, configFile)).catch(() => resolve(root, configFile))
    : undefined
  await ensureProjectSchemaPackage({
    root,
    configFile: configPath ?? null,
    featuresDirectory: featuresRoot ?? null,
    sourceDirectory: props.schemasPackageDirectory,
  }).catch(() => null)
  const conversationDirectory = resolve(projectDataDirectory({ root }), 'conversations')
  props.watcher.add(conversationDirectory)
  if (featuresRoot) props.watcher.add(featuresRoot)
  if (configPath) props.watcher.add(configPath)
  const onChange = (path: string): void => {
    const normalized = resolve(path)
    if (
      (normalized.startsWith(`${conversationDirectory}${sep}`) &&
        normalized.endsWith('.json')) ||
      (featuresRoot &&
        normalized.startsWith(`${featuresRoot}${sep}`) &&
        (normalized.endsWith(`${sep}state.json`) || normalized.endsWith('.ts')))
    )
      props.activityChanged(normalized)
    if (configPath && normalized === configPath) {
      clearProjectConfigCache({ root })
      props.scheduleBroadcast(path)
      return
    }
    if (
      featuresRoot &&
      (normalized === featuresRoot || normalized.startsWith(`${featuresRoot}${sep}`))
    )
      props.scheduleBroadcast(path)
  }
  props.watcher.on('all', (_event, path) => onChange(path))
}
