import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { dirname, isAbsolute, join, relative, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  readProjectFile,
  resolveProjectFile,
  saveProjectFile,
} from '../../core/repositories/projectFiles/projectFiles'

import {
  detectProjectFormatter,
  resolveFormatterExecutable,
  type ProjectFormatterChoice,
} from './detectProjectFormatter/detectProjectFormatter'

const require = createRequire(import.meta.url)
const linter = join(dirname(require.resolve('oxlint/package.json')), 'bin/oxlint')
const typescript = require.resolve('typescript')

type Diagnostic = {
  from: number
  to: number
  severity: 'error' | 'warning'
  message: string
  source: string
}
function run(props: {
  command?: string
  args: string[]
  cwd: string
  input?: string
  timeout?: number
}): Promise<{ stdout: string; stderr: string; code: number | null }> {
  return new Promise((resolve, reject) => {
    const child = spawn(props.command ?? process.execPath, props.args, {
      cwd: props.cwd,
      stdio: 'pipe',
    })
    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => child.kill(), props.timeout ?? 10000)
    child.stdout.setEncoding('utf8').on('data', (value: string) => {
      stdout += value
      if (stdout.length > 3_000_000) child.kill()
    })
    child.stderr.setEncoding('utf8').on('data', (value: string) => {
      stderr += value
      if (stderr.length > 300_000) child.kill()
    })
    child.on('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ stdout, stderr, code })
    })
    child.stdin.on('error', () => {})
    child.stdin.end(props.input ?? '')
  })
}

const supported =
  /\.(?:[cm]?[jt]sx?|jsonc?|json5|css|scss|less|html?|md|mdx|ya?ml|toml|graphql|vue|svelte|astro)$/i
const biomeSupported = /\.(?:[cm]?[jt]sx?|jsonc?|css|graphql|gql)$/i

function supportsFormatter(props: {
  formatter: ProjectFormatterChoice
  path: string
}): boolean {
  return props.formatter.name === 'biome'
    ? biomeSupported.test(props.path)
    : supported.test(props.path)
}

function formatterArguments(props: {
  formatter: ProjectFormatterChoice
  path: string
}): string[] {
  const config = props.formatter.configPath
  if (props.formatter.name === 'biome')
    return [
      'format',
      '--stdin-file-path',
      props.path,
      ...(config ? ['--config-path', config] : []),
    ]
  return ['--stdin-filepath', props.path, ...(config ? ['--config', config] : [])]
}

export async function formatAndSaveProjectFile(props: {
  root: string
  path: string
  text: string
  version: string
}) {
  await resolveProjectFile({ root: props.root, path: props.path })
  let text = props.text
  const { formatter } = detectProjectFormatter({ root: props.root })
  if (supportsFormatter({ formatter, path: props.path })) {
    const executable = resolveFormatterExecutable({
      root: props.root,
      name: formatter.name,
    })
    if (!executable)
      throw new Error(
        `Formatting is configured with ${formatter.name}, but its CLI is not installed in this project.`,
      )
    const result = await run({
      command: executable.kind === 'node' ? process.execPath : executable.executable,
      args:
        executable.kind === 'node'
          ? [
              executable.executable,
              ...formatterArguments({ formatter, path: props.path }),
            ]
          : formatterArguments({ formatter, path: props.path }),
      cwd: props.root,
      input: props.text,
    })
    if (result.code !== 0)
      throw new Error(
        `Formatting failed: ${result.stderr.trim() || `${formatter.name} could not format this file.`}`,
      )
    if (!result.stdout && props.text.length)
      throw new Error('Formatting produced no output.')
    text = result.stdout
    if (props.text.includes('\r\n')) text = text.replace(/\r?\n/g, '\r\n')
  }
  const result = await saveProjectFile({
    root: props.root,
    path: props.path,
    text,
    version: props.version,
  })
  return { ...result, text }
}

const typecheckScript = String.raw`
const ts = require(process.argv[1]);
const path = require('node:path');
const fs = require('node:fs');
const root = fs.realpathSync(process.argv[2]); const target = fs.realpathSync(process.argv[3]);
const library = fs.realpathSync(path.dirname(process.argv[1]));
const inside = (base, value) => value === base || value.startsWith(base + path.sep);
const allowed = value => { try { const actual = fs.realpathSync(value); return inside(root, actual) || inside(library, actual); } catch { return false; } };
const safeSys = { ...ts.sys,
  readFile: file => allowed(file) ? ts.sys.readFile(file) : undefined,
  fileExists: file => allowed(file) && ts.sys.fileExists(file),
  directoryExists: dir => allowed(dir) && ts.sys.directoryExists(dir),
  getDirectories: dir => allowed(dir) ? ts.sys.getDirectories(dir).filter(name => allowed(path.join(dir, name))) : [],
  readDirectory: (dir, ...args) => allowed(dir) ? ts.sys.readDirectory(dir, ...args).filter(allowed) : [],
  realpath: file => allowed(file) ? ts.sys.realpath(file) : file,
};
let text = ''; process.stdin.setEncoding('utf8'); process.stdin.on('data', chunk => text += chunk);
process.stdin.on('end', () => {
  let dir = path.dirname(target), config;
  while (dir === root || dir.startsWith(root + path.sep)) {
    const candidate = path.join(dir, 'tsconfig.json');
    if (fs.existsSync(candidate)) { config = candidate; break; }
    if (dir === root) break; dir = path.dirname(dir);
  }
  let options = { noEmit: true, allowJs: true, checkJs: false, skipLibCheck: true }, names = [target];
  if (config) {
    const parsed = ts.getParsedCommandLineOfConfigFile(config, { noEmit: true }, { ...safeSys, onUnRecoverableConfigFileDiagnostic() {} });
    if (parsed) { options = { ...parsed.options, noEmit: true }; names = parsed.fileNames; if (!names.includes(target)) names.push(target); }
  }
  const host = ts.createCompilerHost(options); const get = host.getSourceFile.bind(host);
  host.readFile = file => path.resolve(file) === target ? text : safeSys.readFile(file);
  host.fileExists = safeSys.fileExists;
  host.directoryExists = safeSys.directoryExists;
  host.getDirectories = safeSys.getDirectories;
  host.realpath = safeSys.realpath;
  host.getSourceFile = (file, lang, onError, fresh) => path.resolve(file) === target ? ts.createSourceFile(file, text, lang, true) : allowed(file) ? get(file, lang, onError, fresh) : undefined;
  const program = ts.createProgram(names, options, host); const source = program.getSourceFile(target);
  const diagnostics = source ? [...program.getSyntacticDiagnostics(source), ...program.getSemanticDiagnostics(source)] : [];
  process.stdout.write(JSON.stringify(diagnostics.slice(0, 200).map(d => ({ from: d.start ?? 0, to: (d.start ?? 0) + Math.max(d.length ?? 1, 1), severity: d.category === ts.DiagnosticCategory.Error ? 'error' : 'warning', message: ts.flattenDiagnosticMessageText(d.messageText, '\n'), source: 'TypeScript' }))));
});`

const definitionScript = String.raw`
const ts = require(process.argv[1]);
const path = require('node:path');
const fs = require('node:fs');
const root = fs.realpathSync(process.argv[2]);
const target = fs.realpathSync(process.argv[3]);
const position = Number(process.argv[4]);
const library = fs.realpathSync(path.dirname(process.argv[1]));
const inside = (base, value) => value === base || value.startsWith(base + path.sep);
const allowed = value => { try { const actual = fs.realpathSync(value); return inside(root, actual) || inside(library, actual); } catch { return false; } };
const safeSys = { ...ts.sys,
  readFile: file => allowed(file) ? ts.sys.readFile(file) : undefined,
  fileExists: file => allowed(file) && ts.sys.fileExists(file),
  directoryExists: dir => allowed(dir) && ts.sys.directoryExists(dir),
  getDirectories: dir => allowed(dir) ? ts.sys.getDirectories(dir).filter(name => allowed(path.join(dir, name))) : [],
  readDirectory: (dir, ...args) => allowed(dir) ? ts.sys.readDirectory(dir, ...args).filter(allowed) : [],
  realpath: file => allowed(file) ? ts.sys.realpath(file) : file,
};
let text = ''; process.stdin.setEncoding('utf8'); process.stdin.on('data', chunk => text += chunk);
process.stdin.on('end', () => {
  let dir = path.dirname(target), config;
  while (inside(root, dir)) {
    const candidate = path.join(dir, 'tsconfig.json');
    if (safeSys.fileExists(candidate)) { config = candidate; break; }
    if (dir === root) break; dir = path.dirname(dir);
  }
  let options = { allowJs: true, checkJs: false, noEmit: true }, names = [target];
  if (config) {
    const parsed = ts.getParsedCommandLineOfConfigFile(config, { noEmit: true }, { ...safeSys, onUnRecoverableConfigFileDiagnostic() {} });
    if (parsed) { options = { ...parsed.options, noEmit: true }; names = parsed.fileNames; if (!names.includes(target)) names.push(target); }
  }
  const host = { ...safeSys, getCompilationSettings: () => options, getScriptFileNames: () => names,
    getScriptVersion: () => '1', getCurrentDirectory: () => root, getDefaultLibFileName: opts => ts.getDefaultLibFilePath(opts),
    getScriptSnapshot: file => { const content = path.resolve(file) === target ? text : safeSys.readFile(file); return content === undefined ? undefined : ts.ScriptSnapshot.fromString(content); },
  };
  const service = ts.createLanguageService(host);
  const definitions = service.getDefinitionAtPosition(target, position) || [];
  const program = service.getProgram();
  const result = definitions.flatMap(definition => {
    const file = path.resolve(definition.fileName);
    if (!allowed(file) || !inside(root, file) || !inside(root, fs.realpathSync(file))) return [];
    const source = program && program.getSourceFile(definition.fileName);
    if (!source) return [];
    const location = source.getLineAndCharacterOfPosition(definition.textSpan.start);
    return [{ path: path.relative(root, file).split(path.sep).join('/'), line: location.line + 1, column: location.character + 1 }];
  });
  process.stdout.write(JSON.stringify(result.slice(0, 20)));
  service.dispose();
});`

export async function findProjectDefinition(props: {
  root: string
  path: string
  text: string
  position: number
}) {
  if (!/\.[cm]?[jt]sx?$/i.test(props.path)) return { definition: null }
  const { target } = await resolveProjectFile({ root: props.root, path: props.path })
  await readProjectFile({ root: props.root, path: props.path })
  if (
    !Number.isInteger(props.position) ||
    props.position < 0 ||
    props.position > props.text.length
  )
    throw new Error('Invalid editor position.')
  const result = await run({
    cwd: props.root,
    args: [
      '-e',
      definitionScript,
      typescript,
      props.root,
      target,
      String(props.position),
    ],
    input: props.text,
    timeout: 20000,
  })
  if (result.code !== 0) throw new Error('Definition lookup is unavailable.')
  const definitions = JSON.parse(result.stdout) as {
    path: string
    line: number
    column: number
  }[]
  for (const definition of definitions) {
    const rel = relative(props.root, join(props.root, definition.path))
    if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) continue
    try {
      await readProjectFile({ root: props.root, path: definition.path })
      return { definition }
    } catch {
      /* Skip definitions outside the editable workspace. */
    }
  }
  return { definition: null }
}

function lintDocument(props: {
  root: string
  target: string
  text: string
}): Promise<Diagnostic[]> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [linter, '--lsp'], {
      cwd: props.root,
      stdio: 'pipe',
    })
    const uri = pathToFileURL(props.target).href
    let buffer = Buffer.alloc(0)
    let finished = false
    const timer = setTimeout(() => finish(new Error('Linting timed out.')), 10000)
    const finish = (error?: Error, diagnostics: Diagnostic[] = []): void => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      child.kill()
      if (error) reject(error)
      else resolve(diagnostics)
    }
    const send = (message: unknown): void => {
      const body = Buffer.from(JSON.stringify(message))
      child.stdin.write(`Content-Length: ${body.length}\r\n\r\n`)
      child.stdin.write(body)
    }
    child.on('error', (error) => finish(error))
    child.on('close', () => finish(new Error('Linting stopped unexpectedly.')))
    child.stdin.on('error', () => {})
    child.stderr.resume()
    child.stdout.on('data', (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk])
      if (buffer.length > 3_000_000) {
        finish(new Error('Lint response is too large.'))
        return
      }
      while (true) {
        const boundary = buffer.indexOf('\r\n\r\n')
        if (boundary < 0) return
        const match = /content-length:\s*(\d+)/i.exec(
          buffer.subarray(0, boundary).toString(),
        )
        if (!match) {
          finish(new Error('Invalid lint response.'))
          return
        }
        const end = boundary + 4 + Number(match[1])
        if (buffer.length < end) return
        let message: {
          id?: number
          method?: string
          params?: {
            uri?: string
            diagnostics?: {
              range: {
                start: { line: number; character: number }
                end: { line: number; character: number }
              }
              severity?: number
              message: string
              code?: string | number
            }[]
          }
        }
        try {
          message = JSON.parse(
            buffer.subarray(boundary + 4, end).toString(),
          ) as typeof message
        } catch {
          finish(new Error('Invalid lint response.'))
          return
        }
        buffer = buffer.subarray(end)
        if (message.id === 1) {
          send({ jsonrpc: '2.0', method: 'initialized', params: {} })
          send({
            jsonrpc: '2.0',
            method: 'textDocument/didOpen',
            params: {
              textDocument: {
                uri,
                languageId: /\.[cm]?tsx?$/i.test(props.target)
                  ? 'typescript'
                  : 'javascript',
                version: 1,
                text: props.text,
              },
            },
          })
        } else if (
          message.method === 'textDocument/publishDiagnostics' &&
          message.params?.uri === uri
        ) {
          const lines = props.text.split('\n')
          const starts: number[] = []
          let offset = 0
          lines.forEach((line) => {
            starts.push(offset)
            offset += line.length + 1
          })
          const result = (message.params.diagnostics ?? [])
            .slice(0, 200)
            .map((diagnostic) => ({
              from:
                (starts[diagnostic.range.start.line] ?? 0) +
                diagnostic.range.start.character,
              to:
                (starts[diagnostic.range.end.line] ?? 0) + diagnostic.range.end.character,
              severity:
                diagnostic.severity === 1 ? ('error' as const) : ('warning' as const),
              message: diagnostic.message,
              source: diagnostic.code ? `oxlint: ${diagnostic.code}` : 'oxlint',
            }))
          finish(undefined, result)
          return
        }
      }
    })
    send({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        processId: process.pid,
        rootUri: pathToFileURL(props.root + '/').href,
        capabilities: {},
        workspaceFolders: null,
      },
    })
  })
}

export async function diagnoseProjectFile(props: {
  root: string
  path: string
  text: string
}) {
  const { target } = await resolveProjectFile({ root: props.root, path: props.path })
  await readProjectFile({ root: props.root, path: props.path })
  const diagnostics: Diagnostic[] = []
  const tasks: Promise<void>[] = []
  if (/\.[cm]?[jt]sx?$/i.test(props.path)) {
    tasks.push(
      run({
        cwd: props.root,
        args: ['-e', typecheckScript, typescript, props.root, target],
        input: props.text,
        timeout: 20000,
      }).then((result) => {
        if (result.code !== 0)
          throw new Error('Type checking is unavailable for this file.')
        diagnostics.push(...(JSON.parse(result.stdout) as Diagnostic[]))
      }),
    )
    tasks.push(
      lintDocument({ root: props.root, target, text: props.text }).then((result) => {
        diagnostics.push(...result)
      }),
    )
  }
  const results = await Promise.allSettled(tasks)
  return {
    diagnostics: diagnostics.map((diagnostic) => ({
      ...diagnostic,
      from: props.text.slice(0, diagnostic.from).replace(/\r\n/g, '\n').length,
      to: props.text.slice(0, diagnostic.to).replace(/\r\n/g, '\n').length,
    })),
    unavailable: results.some((result) => result.status === 'rejected'),
  }
}
