import { createRequire } from 'node:module'
import { isAbsolute, join, relative, sep } from 'node:path'

import {
  readProjectFile,
  resolveProjectFile,
} from '../../core/repositories/projectFiles/projectFiles'
import { run } from '../../core/formatting/runProcess'

const require = createRequire(import.meta.url)
const typescript = require.resolve('typescript')

const completionKinds = [
  'method',
  'function',
  'constructor',
  'field',
  'variable',
  'class',
  'struct',
  'interface',
  'module',
  'property',
  'event',
  'operator',
  'unit',
  'value',
  'constant',
  'enum',
  'enumMember',
  'keyword',
  'text',
  'color',
  'file',
  'reference',
  'custom',
  'folder',
  'typeParameter',
  'snippet',
]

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

const completionScript = String.raw`
const ts = require(process.argv[1]);
const path = require('node:path');
const fs = require('node:fs');
const root = fs.realpathSync(process.argv[2]);
const target = fs.realpathSync(process.argv[3]);
const position = Number(process.argv[4]);
const kinds = JSON.parse(process.argv[5]);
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
  let options = { allowJs: true, checkJs: false, noEmit: true, skipLibCheck: true }, names = [target];
  if (config) {
    const parsed = ts.getParsedCommandLineOfConfigFile(config, { noEmit: true }, { ...safeSys, onUnRecoverableConfigFileDiagnostic() {} });
    if (parsed) { options = { ...parsed.options, noEmit: true, skipLibCheck: true }; names = parsed.fileNames; if (!names.includes(target)) names.push(target); }
  }
  const host = { ...safeSys, getCompilationSettings: () => options, getScriptFileNames: () => names,
    getScriptVersion: () => '1', getCurrentDirectory: () => root, getDefaultLibFileName: opts => ts.getDefaultLibFilePath(opts),
    getScriptSnapshot: file => { const content = path.resolve(file) === target ? text : safeSys.readFile(file); return content === undefined ? undefined : ts.ScriptSnapshot.fromString(content); },
  };
  const service = ts.createLanguageService(host);
  const info = service.getCompletionsAtPosition(target, position, {
    includeExternalModuleExports: true,
    includeInsertTextCompletions: true,
  });
  if (!info) { service.dispose(); process.stdout.write('null'); return; }
  const from = info.span ? info.span.start : position;
  const to = info.span ? info.span.start + info.span.length : position;
  const entries = (info.entries || []).slice(0, 100).map(entry => {
    const detail =
      (typeof entry.source === 'string'
        ? entry.source
        : (entry.source && entry.source.displayName) || ''
      ).trim() || undefined;
    return {
      label: entry.name,
      type: kinds[entry.kind] || 'text',
      detail,
      apply: entry.insertText || entry.name,
    };
  });
  service.dispose();
  process.stdout.write(JSON.stringify({ from, to, options: entries }));
});`

export type ProjectCompletionOption = {
  label: string
  type?: string
  detail?: string
  apply?: string
  info?: string
}

export async function findProjectCompletions(props: {
  root: string
  path: string
  text: string
  position: number
}): Promise<{ from: number; to: number; options: ProjectCompletionOption[] } | null> {
  if (!/\.[cm]?[jt]sx?$/i.test(props.path)) return null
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
      completionScript,
      typescript,
      props.root,
      target,
      String(props.position),
      JSON.stringify(completionKinds),
    ],
    input: props.text,
    timeout: 20000,
  })
  if (result.code !== 0) throw new Error('Completions are unavailable.')
  if (result.stdout.trim() === 'null') return null
  const parsed = JSON.parse(result.stdout) as {
    from: number
    to: number
    options: ProjectCompletionOption[]
  }
  if (!parsed.options?.length) return null
  return {
    from: Math.max(0, Math.min(parsed.from, props.text.length)),
    to: Math.max(0, Math.min(parsed.to, props.text.length)),
    options: parsed.options.filter((option) => option.label),
  }
}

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
