'use strict'

const path = require('node:path')
const Module = require('node:module')

const core = require('@jeremytenjo/code-inspector-core')

const requireFromConfig = Module.createRequire(
  process.platform === 'win32'
    ? require('node:url').pathToFileURL(__filename).href
    : __filename,
)

function readConfig() {
  const raw = process.env.CODE_INSPECTOR_METRO_CONFIG
  if (!raw) throw new Error('Code Inspector Metro configuration is missing.')
  return JSON.parse(raw)
}

function originalTransformer() {
  return requireFromConfig(readConfig().originalTransformerPath)
}

function injectedOptions(config) {
  return {
    bundler: 'metro',
    showSwitch: config.showSwitch,
    hotKeys: config.hotKeys,
    editor: config.editor,
    pathType: 'relative',
  }
}

function recordFor(config) {
  return {
    output: path.join(config.projectRoot, 'node_modules/.cache/code-inspector-metro'),
    root: config.projectRoot,
    envDir: config.projectRoot,
    entry: '',
    port: 0,
  }
}

async function transform(props) {
  const transformer = originalTransformer()
  if (
    props.options.platform !== 'web' ||
    props.options.dev !== true ||
    props.options.customTransformOptions?.environment === 'node' ||
    props.options.customTransformOptions?.environment === 'react-server'
  )
    return transformer.transform(props)

  const config = readConfig()
  const relative = path.relative(config.projectRoot, props.filename)
  if (
    relative === '..' ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative) ||
    relative.split(path.sep).includes('node_modules') ||
    !/\.[cm]?[jt]sx?$/.test(props.filename)
  )
    return transformer.transform(props)

  let source = await core.transformCode({
    content: props.src,
    filePath: props.filename,
    fileType: 'jsx',
    escapeTags: [],
    pathType: 'relative',
    reactNativeWeb: true,
  })

  if (path.resolve(props.filename) === path.resolve(config.injectTo)) {
    const options = injectedOptions(config)
    const record = recordFor(config)
    // The config starts the server and records its port; fall back to
    // starting it here for a config written before that.
    if (!config.port) await core.startServer(options, record)
    const client = core.getInjectedCode(
      options,
      config.port || core.getProjectRecord(record)?.port || 0,
      false,
    )
    source = `${client}\n${source}`
  }

  return transformer.transform({ ...props, src: source })
}

function getCacheKey(props) {
  const { hotKeys, showSwitch, editor, injectTo, port } = readConfig()
  return `code-inspector-metro-3:${JSON.stringify({
    hotKeys,
    showSwitch,
    editor,
    injectTo,
    port,
  })}:${originalTransformer().getCacheKey?.(props) || ''}`
}

exports.transform = transform
exports.getCacheKey = getCacheKey
