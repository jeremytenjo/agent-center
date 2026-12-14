import { readFile, realpath, stat } from 'node:fs/promises'
import { dirname, isAbsolute, relative, resolve } from 'node:path'

import * as ts from 'typescript'

export type LoaderDiagnostic = {
  code: string
  message: string
  file: string
  line?: number
}

type ImportBinding =
  | { kind: 'local'; path: string; imported: string }
  | { kind: 'define'; name: string }
  | { kind: 'unsupported'; reason: string }

type LocalBinding = {
  file: string
  node: ts.Expression
}

type ModuleExports = Record<string, unknown>

const DEFINE_FUNCTIONS = new Set([
  'defineFeature',
  'defineTask',
  'defineRubric',
  'defineEvaluation',
  'defineProductionEvaluation',
  'defineDecision',
  'defineAgentCenterConfig',
])

const RESOLVE_EXTENSIONS = [
  '',
  '.ts',
  '.tsx',
  '.js',
  '.mjs',
  '.cjs',
  '/index.ts',
  '/index.tsx',
  '/index.js',
]

const scriptKindForPath = (path: string): ts.ScriptKind => {
  if (path.endsWith('.tsx')) return ts.ScriptKind.TSX
  if (path.endsWith('.js') || path.endsWith('.mjs') || path.endsWith('.cjs'))
    return ts.ScriptKind.JS
  return ts.ScriptKind.TS
}

type ModuleState = {
  imports: Map<string, ImportBinding>
  locals: Map<string, LocalBinding>
  exportNodes: Map<string, ts.Expression>
  starReexports: string[]
  namespaceReexports: Map<string, string>
  exports: ModuleExports
  status: 'loading' | 'loaded'
}

/**
 * A restricted static evaluator for declarative TypeScript definitions.
 *
 * It never compiles or executes project code. It walks the TypeScript AST and
 * accepts only literals, arrays, objects, local constants, local imports, and
 * the identity helpers exported by Agent Center. Anything with side effects
 * produces a diagnostic instead.
 */
export class StaticModuleLoader {
  private readonly allowedRoot: string
  private readonly label: string
  private readonly labelTitle: string
  private readonly modules = new Map<string, ModuleState>()
  private readonly sourceFiles = new Map<string, ts.SourceFile>()
  private readonly diagnostics: LoaderDiagnostic[] = []
  private readonly evaluationStack = new Set<string>()

  constructor(props: { allowedRoot: string; label?: string }) {
    this.allowedRoot = props.allowedRoot
    this.label = props.label ?? 'feature definition'
    this.labelTitle = `${this.label.charAt(0).toUpperCase()}${this.label.slice(1)}`
  }

  async loadEntry(props: { entryPath: string }): Promise<{
    exports: ModuleExports
    diagnostics: LoaderDiagnostic[]
  }> {
    const entryPath = await this.resolveExistingFile(props.entryPath)
    if (!entryPath) {
      this.addDiagnostic({
        code: 'AC102',
        message: `Could not read ${this.label} entry file at ${props.entryPath}.`,
        file: props.entryPath,
      })
      return { exports: {}, diagnostics: this.diagnostics }
    }

    const exports = await this.loadModule({ path: entryPath })
    return { exports, diagnostics: this.diagnostics }
  }

  private async loadModule(props: { path: string }): Promise<ModuleExports> {
    const existing = this.modules.get(props.path)
    if (existing) {
      if (existing.status === 'loading') {
        this.addDiagnostic({
          code: 'AC102',
          message: `Circular ${this.label} import detected at ${props.path}.`,
          file: props.path,
        })
      }
      return existing.exports
    }

    const source = await readFile(props.path, 'utf8').catch((error: unknown) => {
      this.addDiagnostic({
        code: 'AC102',
        message: `Could not read ${props.path}: ${(error as Error).message}`,
        file: props.path,
      })
      return null
    })
    if (source === null) return {}

    const sourceFile = ts.createSourceFile(
      props.path,
      source,
      ts.ScriptTarget.Latest,
      true,
      scriptKindForPath(props.path),
    )
    this.sourceFiles.set(props.path, sourceFile)

    const state: ModuleState = {
      imports: new Map(),
      locals: new Map(),
      exportNodes: new Map(),
      starReexports: [],
      namespaceReexports: new Map(),
      exports: {},
      status: 'loading',
    }
    this.modules.set(props.path, state)

    for (const statement of sourceFile.statements) {
      this.collectStatement({ statement, sourceFile, state, file: props.path })
    }

    await this.evaluateExports({ state, file: props.path })

    state.status = 'loaded'
    this.modules.set(props.path, state)
    return state.exports
  }

  private collectStatement(props: {
    statement: ts.Statement
    sourceFile: ts.SourceFile
    state: ModuleState
    file: string
  }): void {
    const statement = props.statement

    if (ts.isImportDeclaration(statement)) {
      this.collectImport({ ...props, declaration: statement })
      return
    }

    if (ts.isVariableStatement(statement)) {
      const exported = this.hasModifier({
        node: statement,
        kind: ts.SyntaxKind.ExportKeyword,
      })
      for (const declaration of statement.declarationList.declarations) {
        if (!ts.isIdentifier(declaration.name) || !declaration.initializer) {
          this.addDiagnostic({
            code: 'AC100',
            message: `Only named const/let declarations with an initializer can be used in a ${this.label}.`,
            file: props.file,
            line: this.lineOf({ sourceFile: props.sourceFile, node: declaration }),
          })
          continue
        }
        const name = declaration.name.text
        props.state.locals.set(name, { file: props.file, node: declaration.initializer })
        if (exported) props.state.exportNodes.set(name, declaration.initializer)
      }
      return
    }

    if (ts.isExportAssignment(statement)) {
      if (statement.isExportEquals) {
        this.addDiagnostic({
          code: 'AC100',
          message:
            '`export =` is not supported. Use `export default defineFeature(...)`.',
          file: props.file,
          line: this.lineOf({ sourceFile: props.sourceFile, node: statement }),
        })
        return
      }
      props.state.exportNodes.set('default', statement.expression)
      return
    }

    if (ts.isExportDeclaration(statement)) {
      this.collectExportDeclaration({ ...props, declaration: statement })
      return
    }

    if (
      ts.isFunctionDeclaration(statement) ||
      ts.isClassDeclaration(statement) ||
      ts.isEnumDeclaration(statement)
    ) {
      const exported =
        'modifiers' in statement &&
        statement.modifiers?.some(
          (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
        )
      if (exported) {
        this.addDiagnostic({
          code: 'AC100',
          message: `${this.labelTitle}s must be declarative. Executable functions, classes, and enums are not supported.`,
          file: props.file,
          line: this.lineOf({ sourceFile: props.sourceFile, node: statement }),
        })
      }
      return
    }

    if (ts.isExpressionStatement(statement)) {
      this.addDiagnostic({
        code: 'AC100',
        message: `Top-level expressions are not allowed in ${this.label}s; export declarative data instead.`,
        file: props.file,
        line: this.lineOf({ sourceFile: props.sourceFile, node: statement }),
      })
    }
  }

  private collectImport(props: {
    declaration: ts.ImportDeclaration
    sourceFile: ts.SourceFile
    state: ModuleState
    file: string
  }): void {
    const clause = props.declaration.importClause
    if (!clause) return
    if (clause.phaseModifier === ts.SyntaxKind.TypeKeyword) return

    const specifier = ts.isStringLiteral(props.declaration.moduleSpecifier)
      ? props.declaration.moduleSpecifier.text
      : null
    if (!specifier) return

    const runtimeBindings: { local: string; imported: string }[] = []
    if (clause.name)
      runtimeBindings.push({ local: clause.name.text, imported: 'default' })

    if (clause.namedBindings) {
      if (ts.isNamespaceImport(clause.namedBindings)) {
        runtimeBindings.push({ local: clause.namedBindings.name.text, imported: '*' })
      } else {
        for (const element of clause.namedBindings.elements) {
          if (element.isTypeOnly) continue
          runtimeBindings.push({
            local: element.name.text,
            imported: (element.propertyName ?? element.name).text,
          })
        }
      }
    }

    if (!runtimeBindings.length) return

    for (const binding of runtimeBindings) {
      if (specifier === '@agent-center/schemas/define') {
        if (binding.imported === '*' || !DEFINE_FUNCTIONS.has(binding.imported)) {
          this.addDiagnostic({
            code: 'AC101',
            message: `Only the Agent Center definition helpers may be imported from ${specifier}.`,
            file: props.file,
            line: this.lineOf({ sourceFile: props.sourceFile, node: props.declaration }),
          })
          continue
        }
        props.state.imports.set(binding.local, { kind: 'define', name: binding.imported })
        continue
      }

      if (!specifier.startsWith('./') && !specifier.startsWith('../')) {
        this.addDiagnostic({
          code: 'AC101',
          message: `Runtime import "${specifier}" is not allowed in a ${this.label}. Use a relative import or import types only.`,
          file: props.file,
          line: this.lineOf({ sourceFile: props.sourceFile, node: props.declaration }),
        })
        props.state.imports.set(binding.local, {
          kind: 'unsupported',
          reason: `Unsupported runtime import ${specifier}.`,
        })
        continue
      }

      if (binding.imported === '*') {
        props.state.imports.set(binding.local, {
          kind: 'unsupported',
          reason: `Namespace imports are not supported in ${this.label}s.`,
        })
        continue
      }

      const resolved = resolve(dirname(props.file), specifier)
      props.state.imports.set(binding.local, {
        kind: 'local',
        path: resolved,
        imported: binding.imported,
      })
    }
  }

  private collectExportDeclaration(props: {
    declaration: ts.ExportDeclaration
    sourceFile: ts.SourceFile
    state: ModuleState
    file: string
  }): void {
    const declaration = props.declaration
    const specifier =
      declaration.moduleSpecifier && ts.isStringLiteral(declaration.moduleSpecifier)
        ? declaration.moduleSpecifier.text
        : null

    if (!declaration.exportClause) {
      if (specifier)
        props.state.starReexports.push(resolve(dirname(props.file), specifier))
      return
    }

    if (ts.isNamespaceExport(declaration.exportClause)) {
      if (specifier) {
        props.state.namespaceReexports.set(
          declaration.exportClause.name.text,
          resolve(dirname(props.file), specifier),
        )
      }
      return
    }

    for (const element of declaration.exportClause.elements) {
      if (element.isTypeOnly) continue
      const exportedName = element.name.text
      const localName = (element.propertyName ?? element.name).text
      if (specifier) {
        props.state.namespaceReexports.set(
          `${exportedName}::${localName}`,
          resolve(dirname(props.file), specifier),
        )
        continue
      }
      const local = props.state.locals.get(localName)
      if (!local) {
        this.addDiagnostic({
          code: 'AC103',
          message: `Export "${exportedName}" refers to an unknown local binding "${localName}".`,
          file: props.file,
          line: this.lineOf({ sourceFile: props.sourceFile, node: element }),
        })
        continue
      }
      props.state.exportNodes.set(exportedName, local.node)
    }
  }

  private async evaluateExports(props: {
    state: ModuleState
    file: string
  }): Promise<void> {
    for (const [name, reexport] of props.state.namespaceReexports) {
      const [exportedName, importedName] = name.split('::')
      const modulePath = await this.resolveExistingFile(reexport)
      if (!modulePath) {
        this.addDiagnostic({
          code: 'AC102',
          message: `Could not resolve re-export module ${reexport}.`,
          file: props.file,
        })
        continue
      }
      const exports = await this.loadModule({ path: modulePath })
      props.state.exports[exportedName] = exports[importedName]
    }

    for (const reexport of props.state.starReexports) {
      const modulePath = await this.resolveExistingFile(reexport)
      if (!modulePath) {
        this.addDiagnostic({
          code: 'AC102',
          message: `Could not resolve re-export module ${reexport}.`,
          file: props.file,
        })
        continue
      }
      const exports = await this.loadModule({ path: modulePath })
      for (const [name, value] of Object.entries(exports)) {
        if (name !== 'default') props.state.exports[name] = value
      }
    }

    for (const [name, node] of props.state.exportNodes) {
      const value = await this.evaluate({
        node,
        state: props.state,
        file: props.file,
        sourceFile: this.sourceFileFor(props.file),
      })
      if (value !== undefined) props.state.exports[name] = value
    }
  }

  private async evaluate(props: {
    node: ts.Expression
    state: ModuleState
    file: string
    sourceFile: ts.SourceFile
  }): Promise<unknown> {
    const node = props.node

    if (ts.isParenthesizedExpression(node)) {
      return this.evaluate({ ...props, node: node.expression })
    }
    if (ts.isAsExpression(node)) {
      return this.evaluate({ ...props, node: node.expression })
    }
    if (ts.isSatisfiesExpression(node)) {
      return this.evaluate({ ...props, node: node.expression })
    }
    if (ts.isNonNullExpression(node)) {
      return this.evaluate({ ...props, node: node.expression })
    }
    if (ts.isTypeAssertionExpression(node)) {
      return this.evaluate({ ...props, node: node.expression })
    }

    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      return node.text
    }
    if (ts.isNumericLiteral(node)) {
      return Number(node.text)
    }
    if (node.kind === ts.SyntaxKind.TrueKeyword) return true
    if (node.kind === ts.SyntaxKind.FalseKeyword) return false
    if (node.kind === ts.SyntaxKind.NullKeyword) return null

    if (ts.isTemplateExpression(node)) {
      let value = node.head.text
      for (const span of node.templateSpans) {
        const expression = await this.evaluate({
          ...props,
          node: span.expression,
        })
        if (typeof expression !== 'string' && typeof expression !== 'number') {
          this.addDiagnostic({
            code: 'AC100',
            message: 'Template literal expressions must resolve to strings or numbers.',
            file: props.file,
            line: this.lineOf({ sourceFile: props.sourceFile, node: span.expression }),
          })
          return undefined
        }
        value += String(expression) + span.literal.text
      }
      return value
    }

    if (ts.isArrayLiteralExpression(node)) {
      const values: unknown[] = []
      for (const element of node.elements) {
        if (ts.isSpreadElement(element)) {
          const spread = await this.evaluate({ ...props, node: element.expression })
          if (!Array.isArray(spread)) {
            this.addDiagnostic({
              code: 'AC100',
              message: `Only arrays can be spread inside a ${this.label} array.`,
              file: props.file,
              line: this.lineOf({ sourceFile: props.sourceFile, node: element }),
            })
            continue
          }
          values.push(...spread)
          continue
        }
        values.push(await this.evaluate({ ...props, node: element }))
      }
      return values
    }

    if (ts.isObjectLiteralExpression(node)) {
      const value: Record<string, unknown> = {}
      for (const property of node.properties) {
        if (ts.isPropertyAssignment(property)) {
          const name = this.propertyName({
            name: property.name,
            sourceFile: props.sourceFile,
          })
          if (!name) {
            this.addDiagnostic({
              code: 'AC100',
              message: `Computed property names are not supported in ${this.label}s.`,
              file: props.file,
              line: this.lineOf({ sourceFile: props.sourceFile, node: property.name }),
            })
            continue
          }
          value[name] = await this.evaluate({ ...props, node: property.initializer })
          continue
        }
        if (ts.isShorthandPropertyAssignment(property)) {
          value[property.name.text] = await this.evaluate({
            ...props,
            node: property.name,
          })
          continue
        }
        if (ts.isSpreadAssignment(property)) {
          const spread = await this.evaluate({ ...props, node: property.expression })
          if (!spread || typeof spread !== 'object' || Array.isArray(spread)) {
            this.addDiagnostic({
              code: 'AC100',
              message: `Only objects can be spread inside a ${this.label} object.`,
              file: props.file,
              line: this.lineOf({ sourceFile: props.sourceFile, node: property }),
            })
            continue
          }
          Object.assign(value, spread)
          continue
        }
        this.addDiagnostic({
          code: 'AC100',
          message: `Methods, getters, and setters are not supported in ${this.label}s.`,
          file: props.file,
          line: this.lineOf({ sourceFile: props.sourceFile, node: property }),
        })
      }
      return value
    }

    if (ts.isIdentifier(node)) {
      return this.evaluateIdentifier({ ...props, name: node.text })
    }

    if (ts.isPropertyAccessExpression(node)) {
      const object = await this.evaluate({ ...props, node: node.expression })
      if (!object || typeof object !== 'object' || Array.isArray(object)) {
        this.addDiagnostic({
          code: 'AC100',
          message: `Property access in ${this.label}s must target a plain object.`,
          file: props.file,
          line: this.lineOf({ sourceFile: props.sourceFile, node }),
        })
        return undefined
      }
      const name = node.name.text
      if (!Object.prototype.hasOwnProperty.call(object, name)) {
        this.addDiagnostic({
          code: 'AC103',
          message: `Property "${name}" does not exist on the referenced ${this.label} value.`,
          file: props.file,
          line: this.lineOf({ sourceFile: props.sourceFile, node: node.name }),
        })
        return undefined
      }
      return (object as Record<string, unknown>)[name]
    }

    if (ts.isElementAccessExpression(node)) {
      const object = await this.evaluate({ ...props, node: node.expression })
      if (!object || typeof object !== 'object') {
        this.addDiagnostic({
          code: 'AC100',
          message: `Indexed access in ${this.label}s must target an array or object.`,
          file: props.file,
          line: this.lineOf({ sourceFile: props.sourceFile, node }),
        })
        return undefined
      }
      const key = await this.evaluate({ ...props, node: node.argumentExpression })
      if (typeof key !== 'string' && typeof key !== 'number') {
        this.addDiagnostic({
          code: 'AC100',
          message: `Only string and number indexes are supported in ${this.label}s.`,
          file: props.file,
          line: this.lineOf({
            sourceFile: props.sourceFile,
            node: node.argumentExpression,
          }),
        })
        return undefined
      }
      const value = (object as Record<string, unknown>)[String(key)]
      if (value === undefined) {
        this.addDiagnostic({
          code: 'AC103',
          message: `Index ${JSON.stringify(key)} does not exist on the referenced ${this.label} value.`,
          file: props.file,
          line: this.lineOf({
            sourceFile: props.sourceFile,
            node: node.argumentExpression,
          }),
        })
      }
      return value
    }

    if (ts.isPrefixUnaryExpression(node)) {
      const operand = await this.evaluate({ ...props, node: node.operand })
      if (node.operator === ts.SyntaxKind.MinusToken && typeof operand === 'number')
        return -operand
      if (node.operator === ts.SyntaxKind.PlusToken && typeof operand === 'number')
        return operand
      if (node.operator === ts.SyntaxKind.ExclamationToken) return !operand
      this.addDiagnostic({
        code: 'AC100',
        message: `Unsupported unary expression in ${this.label}.`,
        file: props.file,
        line: this.lineOf({ sourceFile: props.sourceFile, node }),
      })
      return undefined
    }

    if (ts.isBinaryExpression(node)) {
      const left = await this.evaluate({ ...props, node: node.left })
      const right = await this.evaluate({ ...props, node: node.right })
      if (node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
        if (typeof left === 'number' && typeof right === 'number') return left + right
        if (typeof left === 'string' || typeof right === 'string')
          return String(left) + String(right)
      }
      if (
        this.label === 'project config' &&
        (node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
          node.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken)
      ) {
        const equals = node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken
        if (equals) return left === right
        return left !== right
      }
      this.addDiagnostic({
        code: 'AC100',
        message: `Only numeric or string concatenation is supported in ${this.label}s.`,
        file: props.file,
        line: this.lineOf({ sourceFile: props.sourceFile, node }),
      })
      return undefined
    }

    if (ts.isCallExpression(node)) {
      if (
        !ts.isIdentifier(node.expression) ||
        !DEFINE_FUNCTIONS.has(node.expression.text)
      ) {
        this.addDiagnostic({
          code: 'AC100',
          message:
            'Only defineFeature, defineTask, defineRubric, defineEvaluation, defineProductionEvaluation, defineDecision, and defineAgentCenterConfig calls are supported.',
          file: props.file,
          line: this.lineOf({ sourceFile: props.sourceFile, node }),
        })
        return undefined
      }
      if (node.arguments.length !== 1) {
        this.addDiagnostic({
          code: 'AC100',
          message: `${node.expression.text} expects exactly one object argument.`,
          file: props.file,
          line: this.lineOf({ sourceFile: props.sourceFile, node }),
        })
        return undefined
      }
      return this.evaluate({ ...props, node: node.arguments[0] })
    }

    this.addDiagnostic({
      code: 'AC100',
      message: `Unsupported expression in ${this.label}: ${ts.SyntaxKind[node.kind]}. Only declarative data is allowed.`,
      file: props.file,
      line: this.lineOf({ sourceFile: props.sourceFile, node }),
    })
    return undefined
  }

  private async evaluateIdentifier(props: {
    name: string
    state: ModuleState
    file: string
    sourceFile: ts.SourceFile
  }): Promise<unknown> {
    if (props.name === 'undefined') return undefined
    if (this.label === 'project config' && props.name === 'process') return { env: {} }

    const local = props.state.locals.get(props.name)
    if (local) {
      const key = `${local.file}::${props.name}`
      if (this.evaluationStack.has(key)) {
        this.addDiagnostic({
          code: 'AC100',
          message: `Circular local reference detected for "${props.name}".`,
          file: props.file,
        })
        return undefined
      }
      this.evaluationStack.add(key)
      const localSource = this.sourceFileFor(local.file)
      const value = await this.evaluate({
        node: local.node,
        state: this.modules.get(local.file) ?? props.state,
        file: local.file,
        sourceFile: localSource,
      })
      this.evaluationStack.delete(key)
      return value
    }

    const binding = props.state.imports.get(props.name)
    if (!binding) {
      this.addDiagnostic({
        code: 'AC103',
        message: `Unknown identifier "${props.name}" in ${this.label}.`,
        file: props.file,
      })
      return undefined
    }

    if (binding.kind === 'define') {
      return { __agentCenterDefine: binding.name }
    }
    if (binding.kind === 'unsupported') {
      this.addDiagnostic({
        code: 'AC101',
        message: binding.reason,
        file: props.file,
      })
      return undefined
    }

    const modulePath = await this.resolveExistingFile(binding.path)
    if (!modulePath) {
      this.addDiagnostic({
        code: 'AC102',
        message: `Could not resolve imported ${this.label} module ${binding.path}.`,
        file: props.file,
      })
      return undefined
    }
    const exports = await this.loadModule({ path: modulePath })
    const value = exports[binding.imported]
    if (value === undefined) {
      this.addDiagnostic({
        code: 'AC103',
        message: `Module ${binding.path} does not export "${binding.imported}".`,
        file: props.file,
      })
    }
    return value
  }

  private async resolveExistingFile(candidate: string): Promise<string | null> {
    const base = isAbsolute(candidate) ? candidate : resolve(candidate)

    for (const extension of RESOLVE_EXTENSIONS) {
      const path = `${base}${extension}`
      const info = await stat(path).catch(() => null)
      if (!info?.isFile()) continue
      const real = await realpath(path).catch(() => null)
      if (!real) continue
      const relativePath = relative(this.allowedRoot, real)
      if (relativePath.startsWith('..') || isAbsolute(relativePath)) {
        this.addDiagnostic({
          code: 'AC102',
          message: `${this.labelTitle} imports must stay inside ${this.allowedRoot}.`,
          file: path,
        })
        return null
      }
      return real
    }
    return null
  }

  private sourceFileFor(path: string): ts.SourceFile {
    const cached = this.sourceFiles.get(path)
    if (cached) return cached
    const file = ts.createSourceFile(path, '', ts.ScriptTarget.Latest, true)
    this.sourceFiles.set(path, file)
    return file
  }

  private propertyName(props: {
    name: ts.PropertyName
    sourceFile: ts.SourceFile
  }): string | null {
    if (
      ts.isIdentifier(props.name) ||
      ts.isStringLiteral(props.name) ||
      ts.isNumericLiteral(props.name)
    ) {
      return props.name.text
    }
    return null
  }

  private hasModifier(props: { node: ts.Node; kind: ts.SyntaxKind }): boolean {
    const modifiers = ts.canHaveModifiers(props.node)
      ? ts.getModifiers(props.node)
      : undefined
    return Boolean(modifiers?.some((modifier) => modifier.kind === props.kind))
  }

  private lineOf(props: {
    sourceFile: ts.SourceFile
    node: ts.Node
  }): number | undefined {
    if (!props.node) return undefined
    return (
      props.sourceFile.getLineAndCharacterOfPosition(
        props.node.getStart(props.sourceFile),
      ).line + 1
    )
  }

  private addDiagnostic(props: LoaderDiagnostic): void {
    if (
      this.diagnostics.some(
        (diagnostic) =>
          diagnostic.code === props.code &&
          diagnostic.message === props.message &&
          diagnostic.file === props.file &&
          diagnostic.line === props.line,
      )
    ) {
      return
    }
    this.diagnostics.push(props)
  }
}
