import * as ts from 'typescript'

import { DEFINE_FUNCTIONS } from '../collectImportBindings'

/** What evaluating one expression needs from the loader walking its module. */
export type ExpressionContext = {
  /** Names the kind of file in diagnostics, such as "feature definition". */
  label: string
  /** Evaluates a nested expression in the same module. */
  evaluate: (node: ts.Expression) => Promise<unknown>
  evaluateIdentifier: (name: string) => Promise<unknown>
  report: (diagnostic: { code: string; message: string; node: ts.Node }) => void
}

export function propertyName(name: ts.PropertyName): string | null {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) {
    return name.text
  }
  return null
}

/**
 * Evaluates one declarative expression: literals, templates, arrays, objects,
 * property and index access, simple operators and the definition helpers.
 * Anything else is reported and evaluates to undefined.
 */
export async function evaluateExpression(
  node: ts.Expression,
  context: ExpressionContext,
): Promise<unknown> {
  if (ts.isParenthesizedExpression(node)) {
    return context.evaluate(node.expression)
  }
  if (ts.isAsExpression(node)) {
    return context.evaluate(node.expression)
  }
  if (ts.isSatisfiesExpression(node)) {
    return context.evaluate(node.expression)
  }
  if (ts.isNonNullExpression(node)) {
    return context.evaluate(node.expression)
  }
  if (ts.isTypeAssertionExpression(node)) {
    return context.evaluate(node.expression)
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

  if (ts.isTemplateExpression(node)) return evaluateTemplate({ node, context })
  if (ts.isArrayLiteralExpression(node)) return evaluateArray({ node, context })
  if (ts.isObjectLiteralExpression(node)) return evaluateObject({ node, context })
  if (ts.isIdentifier(node)) {
    return context.evaluateIdentifier(node.text)
  }

  if (ts.isPropertyAccessExpression(node))
    return evaluatePropertyAccess({ node, context })
  if (ts.isElementAccessExpression(node)) return evaluateElementAccess({ node, context })
  if (ts.isPrefixUnaryExpression(node)) return evaluateUnary({ node, context })
  if (ts.isBinaryExpression(node)) return evaluateBinary({ node, context })
  if (ts.isCallExpression(node)) return evaluateCall({ node, context })
  context.report({
    code: 'AC100',
    message: `Unsupported expression in ${context.label}: ${ts.SyntaxKind[node.kind]}. Only declarative data is allowed.`,
    node: node,
  })
  return undefined
}

async function evaluateTemplate(props: {
  node: ts.TemplateExpression
  context: ExpressionContext
}): Promise<unknown> {
  const { node, context } = props
  let value = node.head.text
  for (const span of node.templateSpans) {
    const expression = await context.evaluate(span.expression)
    if (typeof expression !== 'string' && typeof expression !== 'number') {
      context.report({
        code: 'AC100',
        message: 'Template literal expressions must resolve to strings or numbers.',
        node: span.expression,
      })
      return undefined
    }
    value += String(expression) + span.literal.text
  }
  return value
}

async function evaluateArray(props: {
  node: ts.ArrayLiteralExpression
  context: ExpressionContext
}): Promise<unknown> {
  const { node, context } = props
  const values: unknown[] = []
  for (const element of node.elements) {
    if (ts.isSpreadElement(element)) {
      const spread = await context.evaluate(element.expression)
      if (!Array.isArray(spread)) {
        context.report({
          code: 'AC100',
          message: `Only arrays can be spread inside a ${context.label} array.`,
          node: element,
        })
        continue
      }
      values.push(...spread)
      continue
    }
    values.push(await context.evaluate(element))
  }
  return values
}

async function evaluateObject(props: {
  node: ts.ObjectLiteralExpression
  context: ExpressionContext
}): Promise<unknown> {
  const { node, context } = props
  const value: Record<string, unknown> = {}
  for (const property of node.properties) {
    if (ts.isPropertyAssignment(property)) {
      const name = propertyName(property.name)
      if (!name) {
        context.report({
          code: 'AC100',
          message: `Computed property names are not supported in ${context.label}s.`,
          node: property.name,
        })
        continue
      }
      value[name] = await context.evaluate(property.initializer)
      continue
    }
    if (ts.isShorthandPropertyAssignment(property)) {
      value[property.name.text] = await context.evaluate(property.name)
      continue
    }
    if (ts.isSpreadAssignment(property)) {
      const spread = await context.evaluate(property.expression)
      if (!spread || typeof spread !== 'object' || Array.isArray(spread)) {
        context.report({
          code: 'AC100',
          message: `Only objects can be spread inside a ${context.label} object.`,
          node: property,
        })
        continue
      }
      Object.assign(value, spread)
      continue
    }
    context.report({
      code: 'AC100',
      message: `Methods, getters, and setters are not supported in ${context.label}s.`,
      node: property,
    })
  }
  return value
}

async function evaluatePropertyAccess(props: {
  node: ts.PropertyAccessExpression
  context: ExpressionContext
}): Promise<unknown> {
  const { node, context } = props
  const object = await context.evaluate(node.expression)
  if (!object || typeof object !== 'object' || Array.isArray(object)) {
    context.report({
      code: 'AC100',
      message: `Property access in ${context.label}s must target a plain object.`,
      node: node,
    })
    return undefined
  }
  const name = node.name.text
  if (!Object.prototype.hasOwnProperty.call(object, name)) {
    context.report({
      code: 'AC103',
      message: `Property "${name}" does not exist on the referenced ${context.label} value.`,
      node: node.name,
    })
    return undefined
  }
  return (object as Record<string, unknown>)[name]
}

async function evaluateElementAccess(props: {
  node: ts.ElementAccessExpression
  context: ExpressionContext
}): Promise<unknown> {
  const { node, context } = props
  const object = await context.evaluate(node.expression)
  if (!object || typeof object !== 'object') {
    context.report({
      code: 'AC100',
      message: `Indexed access in ${context.label}s must target an array or object.`,
      node: node,
    })
    return undefined
  }
  const key = await context.evaluate(node.argumentExpression)
  if (typeof key !== 'string' && typeof key !== 'number') {
    context.report({
      code: 'AC100',
      message: `Only string and number indexes are supported in ${context.label}s.`,
      node: node.argumentExpression,
    })
    return undefined
  }
  const value = (object as Record<string, unknown>)[String(key)]
  if (value === undefined) {
    context.report({
      code: 'AC103',
      message: `Index ${JSON.stringify(key)} does not exist on the referenced ${context.label} value.`,
      node: node.argumentExpression,
    })
  }
  return value
}

async function evaluateUnary(props: {
  node: ts.PrefixUnaryExpression
  context: ExpressionContext
}): Promise<unknown> {
  const { node, context } = props
  const operand = await context.evaluate(node.operand)
  if (node.operator === ts.SyntaxKind.MinusToken && typeof operand === 'number')
    return -operand
  if (node.operator === ts.SyntaxKind.PlusToken && typeof operand === 'number')
    return operand
  if (node.operator === ts.SyntaxKind.ExclamationToken) return !operand
  context.report({
    code: 'AC100',
    message: `Unsupported unary expression in ${context.label}.`,
    node: node,
  })
  return undefined
}

async function evaluateBinary(props: {
  node: ts.BinaryExpression
  context: ExpressionContext
}): Promise<unknown> {
  const { node, context } = props
  const left = await context.evaluate(node.left)
  const right = await context.evaluate(node.right)
  if (node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    if (typeof left === 'number' && typeof right === 'number') return left + right
    if (typeof left === 'string' || typeof right === 'string')
      return String(left) + String(right)
  }
  if (
    context.label === 'project config' &&
    (node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
      node.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken)
  ) {
    const equals = node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken
    if (equals) return left === right
    return left !== right
  }
  context.report({
    code: 'AC100',
    message: `Only numeric or string concatenation is supported in ${context.label}s.`,
    node: node,
  })
  return undefined
}

async function evaluateCall(props: {
  node: ts.CallExpression
  context: ExpressionContext
}): Promise<unknown> {
  const { node, context } = props
  if (!ts.isIdentifier(node.expression) || !DEFINE_FUNCTIONS.has(node.expression.text)) {
    context.report({
      code: 'AC100',
      message:
        'Only defineFeature, defineTask, defineRubric, defineEvaluation, defineProductionEvaluation, defineDecision, and defineAgentCenterConfig calls are supported.',
      node: node,
    })
    return undefined
  }
  if (node.arguments.length !== 1) {
    context.report({
      code: 'AC100',
      message: `${node.expression.text} expects exactly one object argument.`,
      node: node,
    })
    return undefined
  }
  return context.evaluate(node.arguments[0])
}
