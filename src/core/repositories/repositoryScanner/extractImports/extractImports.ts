import * as ts from 'typescript'

export type ExtractedImport = {
  specifier: string
  kind: 'relative' | 'alias' | 'package'
  importedNames: string[]
}

export function extractImports(props: { filePath: string; source: string }): {
  imports: ExtractedImport[]
  exportedNames: string[]
} {
  const sourceFile = ts.createSourceFile(
    props.filePath,
    props.source,
    ts.ScriptTarget.Latest,
    true,
    props.filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  )
  const imports: ExtractedImport[] = []
  const exportedNames = new Set<string>()

  const addImport = (declaration: ts.ImportDeclaration | ts.ExportDeclaration): void => {
    const specifier = declaration.moduleSpecifier
    if (!specifier || !ts.isStringLiteral(specifier)) return
    const kind = specifier.text.startsWith('.')
      ? 'relative'
      : specifier.text.startsWith('@/')
        ? 'alias'
        : 'package'
    const importedNames: string[] = []
    if (ts.isImportDeclaration(declaration) && declaration.importClause) {
      if (declaration.importClause.name) importedNames.push('default')
      const bindings = declaration.importClause.namedBindings
      if (bindings && ts.isNamedImports(bindings)) {
        for (const element of bindings.elements) {
          importedNames.push((element.propertyName ?? element.name).text)
        }
      }
    }
    imports.push({ specifier: specifier.text, kind, importedNames })
  }

  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) addImport(node)
    if (ts.isExportDeclaration(node) && node.moduleSpecifier) addImport(node)
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword
    ) {
      const argument = node.arguments[0]
      if (argument && ts.isStringLiteral(argument)) {
        const kind = argument.text.startsWith('.')
          ? 'relative'
          : argument.text.startsWith('@/')
            ? 'alias'
            : 'package'
        imports.push({ specifier: argument.text, kind, importedNames: [] })
      }
    }

    if (ts.isExportAssignment(node)) exportedNames.add('default')
    if (
      (ts.isFunctionDeclaration(node) ||
        ts.isClassDeclaration(node) ||
        ts.isInterfaceDeclaration(node) ||
        ts.isTypeAliasDeclaration(node) ||
        ts.isEnumDeclaration(node)) &&
      node.name &&
      node.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)
    ) {
      exportedNames.add(node.name.text)
    }
    if (ts.isVariableStatement(node)) {
      const exported = node.modifiers?.some(
        (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
      )
      if (exported) {
        for (const declaration of node.declarationList.declarations) {
          if (ts.isIdentifier(declaration.name)) exportedNames.add(declaration.name.text)
        }
      }
    }
    if (
      ts.isExportDeclaration(node) &&
      node.exportClause &&
      ts.isNamedExports(node.exportClause)
    ) {
      for (const element of node.exportClause.elements)
        exportedNames.add(element.name.text)
    }

    ts.forEachChild(node, visit)
  }
  visit(sourceFile)

  return { imports, exportedNames: [...exportedNames].sort() }
}
