import * as ts from 'typescript'

type Plain = string | number | boolean | null | Plain[] | { [key: string]: Plain }
type Edit = { start: number; end: number; text: string }

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function deepEqual(left: unknown, right: unknown): boolean {
  if (left === right) return true
  if (Array.isArray(left) && Array.isArray(right))
    return (
      left.length === right.length && left.every((item, i) => deepEqual(item, right[i]))
    )
  if (isRecord(left) && isRecord(right)) {
    const keys = Object.keys(left).filter((key) => left[key] !== undefined)
    const otherKeys = Object.keys(right).filter((key) => right[key] !== undefined)
    return (
      keys.length === otherKeys.length &&
      keys.every((key) => deepEqual(left[key], right[key]))
    )
  }
  return false
}

const identifier = /^[A-Za-z_$][A-Za-z0-9_$]*$/

/** A source literal for a config value; the project formatter settles its style. */
function literal(value: unknown, indent: string): string {
  if (typeof value === 'string') return JSON.stringify(value)
  if (typeof value === 'number' || typeof value === 'boolean' || value === null)
    return String(value)
  if (Array.isArray(value))
    return `[${value.map((item) => literal(item, indent)).join(', ')}]`
  if (isRecord(value)) {
    const entries = Object.entries(value).filter(([, item]) => item !== undefined)
    if (entries.length === 0) return '{}'
    const inner = `${indent}  `
    return `{\n${entries
      .map(([key, item]) => `${inner}${propertyKey(key)}: ${literal(item, inner)},`)
      .join('\n')}\n${indent}}`
  }
  throw new Error('Unsupported config value.')
}

const propertyKey = (key: string): string =>
  identifier.test(key) ? key : JSON.stringify(key)

function propertyName(node: ts.ObjectLiteralElementLike): string | null {
  if (!ts.isPropertyAssignment(node)) return null
  const name = node.name
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name))
    return name.text
  return null
}

function unwrap(node: ts.Expression): ts.Expression {
  let current = node
  for (;;) {
    if (
      ts.isParenthesizedExpression(current) ||
      ts.isAsExpression(current) ||
      ts.isSatisfiesExpression(current) ||
      ts.isTypeAssertionExpression(current)
    )
      current = current.expression
    else return current
  }
}

function lineIndent(source: string, position: number): string {
  const lineStart = source.lastIndexOf('\n', position - 1) + 1
  return source.slice(lineStart).match(/^[ \t]*/)?.[0] ?? ''
}

class Unsupported extends Error {}

/**
 * Edits `object` so it evaluates to `desired`, touching only keys whose value
 * changed. Untouched properties, comments, ordering, and expressions stay as
 * written. Throws Unsupported when the change cannot be made in place.
 */
function editObject(props: {
  source: string
  object: ts.ObjectLiteralExpression
  current: Record<string, unknown>
  desired: Record<string, unknown>
  edits: Edit[]
}): void {
  const { source, object, current, desired, edits } = props
  const seen = new Set<string>()
  const properties = object.properties
  for (const [index, property] of properties.entries()) {
    const name = propertyName(property)
    // Spreads, shorthands, methods, and computed keys cannot be edited safely.
    if (name === null || !ts.isPropertyAssignment(property)) throw new Unsupported()
    seen.add(name)
    const next = desired[name]
    if (deepEqual(current[name], next)) continue
    if (next === undefined) {
      // Remove the property with its own comments and trailing comma.
      const start = property.getFullStart()
      const following = properties[index + 1]
      const end = following
        ? following.getFullStart()
        : properties.hasTrailingComma
          ? source.indexOf(',', property.getEnd()) + 1
          : property.getEnd()
      edits.push({ start, end, text: '' })
      continue
    }
    const initializer = unwrap(property.initializer)
    if (
      isRecord(next) &&
      isRecord(current[name]) &&
      ts.isObjectLiteralExpression(initializer)
    ) {
      editObject({
        source,
        object: initializer,
        current: current[name] as Record<string, unknown>,
        desired: next,
        edits,
      })
      continue
    }
    edits.push({
      start: property.initializer.getStart(),
      end: property.initializer.getEnd(),
      text: literal(next, lineIndent(source, property.getStart())),
    })
  }
  const added = Object.entries(desired).filter(
    ([key, value]) =>
      value !== undefined && !seen.has(key) && !deepEqual(current[key], value),
  )
  if (added.length === 0) return
  const last = properties[properties.length - 1]
  const indent = last
    ? lineIndent(source, last.getStart())
    : `${lineIndent(source, object.getStart())}  `
  const text = added
    .map(([key, value]) => `${indent}${propertyKey(key)}: ${literal(value, indent)},`)
    .join('\n')
  if (!last) {
    edits.push({
      start: object.getStart(),
      end: object.getEnd(),
      text: `{\n${text}\n${lineIndent(source, object.getStart())}}`,
    })
    return
  }
  const hasTrailingComma = properties.hasTrailingComma
  const afterLast = hasTrailingComma
    ? source.indexOf(',', last.getEnd()) + 1
    : last.getEnd()
  edits.push({
    start: afterLast,
    end: afterLast,
    text: `${hasTrailingComma ? '' : ','}\n${text}`,
  })
}

function exportedObject(file: ts.SourceFile): ts.ObjectLiteralExpression | null {
  const constants = new Map<string, ts.Expression>()
  let exported: ts.Expression | null = null
  for (const statement of file.statements) {
    if (ts.isVariableStatement(statement))
      for (const declaration of statement.declarationList.declarations)
        if (ts.isIdentifier(declaration.name) && declaration.initializer)
          constants.set(declaration.name.text, declaration.initializer)
    if (ts.isExportAssignment(statement) && !statement.isExportEquals)
      exported = statement.expression
  }
  let current = exported
  for (let depth = 0; current && depth < 8; depth += 1) {
    current = unwrap(current)
    if (ts.isObjectLiteralExpression(current)) return current
    if (ts.isCallExpression(current) && current.arguments.length === 1)
      current = current.arguments[0]!
    else if (ts.isIdentifier(current)) current = constants.get(current.text) ?? null
    else return null
  }
  return null
}

/**
 * Rewrites only the config values that changed between `current` and
 * `desired`, keeping comments, imports, and untouched code exactly as written.
 * Returns null when the file's shape cannot be edited in place.
 */
export function editProjectConfigSource(props: {
  source: string
  current: Record<string, unknown>
  desired: Record<string, unknown>
}): string | null {
  const file = ts.createSourceFile(
    'agent-center.config.ts',
    props.source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  )
  const object = exportedObject(file)
  if (!object) return null
  const edits: Edit[] = []
  try {
    editObject({
      source: props.source,
      object,
      current: props.current,
      desired: props.desired as Record<string, Plain>,
      edits,
    })
  } catch (error) {
    if (error instanceof Unsupported) return null
    throw error
  }
  return edits
    .sort((left, right) => right.start - left.start)
    .reduce(
      (text, edit) => `${text.slice(0, edit.start)}${edit.text}${text.slice(edit.end)}`,
      props.source,
    )
}
