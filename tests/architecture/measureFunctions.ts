import ts from 'typescript'

/** A function longer than the limit, named by the chain of declarations that contain it. */
export type MeasuredFunction = { key: string; lines: number }

/**
 * Measures every function in a source file: declarations, methods, accessors,
 * arrow functions and function expressions. A function counts its lines of
 * code, so blank lines and comment-only lines are left out, matching ESLint's
 * `max-lines-per-function` with `skipBlankLines` and `skipComments`. Nested
 * functions count toward their parent too.
 *
 * The key is `<file>::<path>`, where the path joins the names of the
 * declarations, properties and calls around the function (`ContentEditor`,
 * `routes.handle`, `useEffect(callback)`). Keys stay stable while line numbers
 * move; a repeated path gets a `#2`, `#3` suffix in source order.
 */
export function measureFunctions(props: {
  file: string
  text: string
}): MeasuredFunction[] {
  const source = ts.createSourceFile(
    props.file,
    props.text,
    ts.ScriptTarget.Latest,
    true,
    props.file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  )
  const codeLines = codeLineIndex({ source })
  const seen = new Map<string, number>()
  const measured: MeasuredFunction[] = []

  const visit = (node: ts.Node, path: string[]): void => {
    const name = nodeName({ node })
    const nextPath = name ? [...path, name] : path
    if (isFunction(node)) {
      const start = source.getLineAndCharacterOfPosition(node.getStart(source)).line
      const end = source.getLineAndCharacterOfPosition(node.getEnd()).line
      const base = nextPath.length ? nextPath.join('.') : '<anonymous>'
      const count = (seen.get(base) ?? 0) + 1
      seen.set(base, count)
      measured.push({
        key: `${props.file}::${count > 1 ? `${base}#${count}` : base}`,
        lines: codeLines(start, end),
      })
    }
    ts.forEachChild(node, (child) => visit(child, nextPath))
  }
  visit(source, [])
  return measured
}

function isFunction(node: ts.Node): boolean {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isArrowFunction(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isGetAccessorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node) ||
    ts.isConstructorDeclaration(node)
  )
}

/** The name a node contributes to the path of the functions inside it. */
function nodeName(props: { node: ts.Node }): string | undefined {
  const { node } = props
  if (
    (ts.isFunctionDeclaration(node) ||
      ts.isClassDeclaration(node) ||
      ts.isMethodDeclaration(node) ||
      ts.isGetAccessorDeclaration(node) ||
      ts.isSetAccessorDeclaration(node) ||
      ts.isPropertyAssignment(node) ||
      ts.isPropertyDeclaration(node) ||
      ts.isVariableDeclaration(node)) &&
    node.name
  )
    return ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)
      ? node.name.text
      : node.name.getText()
  if (ts.isConstructorDeclaration(node)) return 'constructor'
  if (ts.isCallExpression(node)) {
    const callee = node.expression
    const text = ts.isIdentifier(callee)
      ? callee.text
      : ts.isPropertyAccessExpression(callee)
        ? callee.name.text
        : undefined
    return text ? `${text}()` : undefined
  }
  return undefined
}

/** Counts the lines between two zero-based line numbers that hold code. */
function codeLineIndex(props: { source: ts.SourceFile }) {
  const text = props.source.getFullText()
  const lineStarts = props.source.getLineStarts()
  const hasCode = Array.from({ length: lineStarts.length }, () => false)
  const scanner = ts.createScanner(
    ts.ScriptTarget.Latest,
    true,
    props.source.languageVariant,
    text,
  )
  // Mark every line a non-trivia token touches, so comments and blank lines stay unmarked.
  for (
    let kind = scanner.scan();
    kind !== ts.SyntaxKind.EndOfFileToken;
    kind = scanner.scan()
  ) {
    const first = props.source.getLineAndCharacterOfPosition(scanner.getTokenStart()).line
    const last = props.source.getLineAndCharacterOfPosition(scanner.getTokenEnd()).line
    for (let line = first; line <= last; line += 1) hasCode[line] = true
  }
  return (start: number, end: number): number => {
    let count = 0
    for (let line = start; line <= end; line += 1) if (hasCode[line]) count += 1
    return count
  }
}
