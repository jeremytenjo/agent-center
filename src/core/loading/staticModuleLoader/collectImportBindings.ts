import { dirname, resolve } from 'node:path'

import * as ts from 'typescript'

export type ImportBinding =
  | { kind: 'local'; path: string; imported: string }
  | { kind: 'define'; name: string }
  | { kind: 'unsupported'; reason: string }

export const DEFINE_FUNCTIONS = new Set([
  'defineFeature',
  'defineTask',
  'defineRubric',
  'defineEvaluation',
  'defineProductionEvaluation',
  'defineDecision',
  'defineAgentCenterConfig',
])

const DEFINE_MODULE = '@agent-center/schemas/define'

/**
 * Reads the runtime bindings of one import declaration. Type-only imports are
 * ignored; only the definition helpers and relative imports become usable
 * bindings, and every rejected import is returned as an error message.
 */
export function collectImportBindings(props: {
  declaration: ts.ImportDeclaration
  file: string
  label: string
}): { bindings: [local: string, binding: ImportBinding][]; errors: string[] } {
  const bindings: [string, ImportBinding][] = []
  const errors: string[] = []
  const clause = props.declaration.importClause
  if (!clause || clause.phaseModifier === ts.SyntaxKind.TypeKeyword)
    return { bindings, errors }

  const specifier = ts.isStringLiteral(props.declaration.moduleSpecifier)
    ? props.declaration.moduleSpecifier.text
    : null
  if (!specifier) return { bindings, errors }

  const runtimeBindings: { local: string; imported: string }[] = []
  if (clause.name) runtimeBindings.push({ local: clause.name.text, imported: 'default' })

  if (clause.namedBindings) {
    if (ts.isNamespaceImport(clause.namedBindings)) {
      runtimeBindings.push({
        local: clause.namedBindings.name.text,
        imported: '*',
      })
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

  for (const binding of runtimeBindings) {
    if (specifier === DEFINE_MODULE) {
      if (binding.imported === '*' || !DEFINE_FUNCTIONS.has(binding.imported)) {
        errors.push(
          `Only the Agent Center definition helpers may be imported from ${specifier}.`,
        )
        continue
      }
      bindings.push([binding.local, { kind: 'define', name: binding.imported }])
      continue
    }

    if (!specifier.startsWith('./') && !specifier.startsWith('../')) {
      errors.push(
        `Runtime import "${specifier}" is not allowed in a ${props.label}. Use a relative import or import types only.`,
      )
      bindings.push([
        binding.local,
        {
          kind: 'unsupported',
          reason: `Unsupported runtime import ${specifier}.`,
        },
      ])
      continue
    }

    if (binding.imported === '*') {
      bindings.push([
        binding.local,
        {
          kind: 'unsupported',
          reason: `Namespace imports are not supported in ${props.label}s.`,
        },
      ])
      continue
    }

    bindings.push([
      binding.local,
      {
        kind: 'local',
        path: resolve(dirname(props.file), specifier),
        imported: binding.imported,
      },
    ])
  }
  return { bindings, errors }
}
