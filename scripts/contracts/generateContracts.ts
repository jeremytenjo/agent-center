import { writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import type { z } from 'zod'

import { decisionSchema } from '../../src/schemas/decision.schema'
import {
  evaluationDefinitionSchema,
  productionEvaluationDefinitionSchema,
  rubricSchema,
} from '../../src/schemas/evaluation.schema'
import { featureDefinitionSchema } from '../../src/schemas/feature.schema'
import { projectConfigSchema } from '../../src/schemas/projectConfig.schema'
import { taskDefinitionSchema } from '../../src/schemas/task.schema'

type JsonSchema = Record<string, unknown>

type ContractType = {
  name: string
  schema: z.ZodType
}

type ContractFunction = {
  name: string
  input: string
}

const contractTypes: ContractType[] = [
  { name: 'ProjectConfigInput', schema: projectConfigSchema },
  { name: 'FeatureDefinitionInput', schema: featureDefinitionSchema },
  { name: 'TaskDefinitionInput', schema: taskDefinitionSchema },
  { name: 'RubricInput', schema: rubricSchema },
  { name: 'EvaluationDefinitionInput', schema: evaluationDefinitionSchema },
  {
    name: 'ProductionEvaluationDefinitionInput',
    schema: productionEvaluationDefinitionSchema,
  },
  { name: 'DecisionInput', schema: decisionSchema },
]

const contractFunctions: ContractFunction[] = [
  { name: 'defineAgentCenterConfig', input: 'ProjectConfigInput' },
  { name: 'defineFeature', input: 'FeatureDefinitionInput' },
  { name: 'defineTask', input: 'TaskDefinitionInput' },
  { name: 'defineRubric', input: 'RubricInput' },
  { name: 'defineEvaluation', input: 'EvaluationDefinitionInput' },
  { name: 'defineProductionEvaluation', input: 'ProductionEvaluationDefinitionInput' },
  { name: 'defineDecision', input: 'DecisionInput' },
]

const indent = (props: { depth: number }): string => '  '.repeat(props.depth)

const quote = (props: { value: unknown }): string =>
  typeof props.value === 'string'
    ? `'${props.value.replace(/'/g, "\\'")}'`
    : String(props.value)

const asSchema = (props: { value: unknown }): JsonSchema | null =>
  props.value && typeof props.value === 'object' ? (props.value as JsonSchema) : null

const requiredNames = (props: { schema: JsonSchema }): Set<string> =>
  new Set(
    Array.isArray(props.schema.required)
      ? props.schema.required.filter((name): name is string => typeof name === 'string')
      : [],
  )

const unionMembers = (props: { schema: JsonSchema }): JsonSchema[] | null => {
  for (const key of ['anyOf', 'oneOf']) {
    const members = props.schema[key]
    if (Array.isArray(members) && members.length > 0)
      return members.map((member) => asSchema({ value: member }) ?? {})
  }
  return null
}

const literalFromConst = (props: { schema: JsonSchema }): string | null =>
  'const' in props.schema ? quote({ value: props.schema.const }) : null

function enumType(props: { schema: JsonSchema }): string | null {
  const values = props.schema.enum
  if (!Array.isArray(values) || values.length === 0) return null
  return values.map((value) => quote({ value })).join(' | ')
}

function objectType(props: { schema: JsonSchema; depth: number }): string {
  const properties =
    props.schema.properties && typeof props.schema.properties === 'object'
      ? (props.schema.properties as Record<string, unknown>)
      : {}
  const names = Object.keys(properties)
  const additional = asSchema({ value: props.schema.additionalProperties })
  if (names.length === 0)
    return additional
      ? `Record<string, ${schemaType({ schema: additional, depth: props.depth })}>`
      : 'Record<string, unknown>'
  const required = requiredNames({ schema: props.schema })
  const lines = names.map((name) => {
    const value = asSchema({ value: properties[name] }) ?? {}
    const optional = required.has(name) ? '' : '?'
    return `${indent({ depth: props.depth + 1 })}${name}${optional}: ${schemaType({
      schema: value,
      depth: props.depth + 1,
    })}`
  })
  return `{\n${lines.join('\n')}\n${indent({ depth: props.depth })}}`
}

function arrayType(props: { schema: JsonSchema; depth: number }): string {
  const items = asSchema({ value: props.schema.items }) ?? {}
  const item = schemaType({ schema: items, depth: props.depth })
  if (item.includes('\n')) return `Array<${item}>`
  return item.includes(' | ') ? `(${item})[]` : `${item}[]`
}

function schemaType(props: { schema: JsonSchema; depth: number }): string {
  const schema = props.schema

  const constType = literalFromConst({ schema })
  if (constType) return constType

  const enumValues = enumType({ schema })
  if (enumValues) return enumValues

  const members = unionMembers({ schema })
  if (members) {
    const types = members.map((member) =>
      schemaType({ schema: member, depth: props.depth }),
    )
    return Array.from(new Set(types)).join(' | ')
  }

  if (Array.isArray(schema.allOf)) {
    const types = schema.allOf.map((member) =>
      schemaType({ schema: asSchema({ value: member }) ?? {}, depth: props.depth }),
    )
    return types.join(' & ')
  }

  const declared = schema.type
  if (Array.isArray(declared)) {
    const types = declared.map((entry) =>
      schemaType({ schema: { ...schema, type: entry }, depth: props.depth }),
    )
    return Array.from(new Set(types)).join(' | ')
  }

  if (declared === 'string') return 'string'
  if (declared === 'number' || declared === 'integer') return 'number'
  if (declared === 'boolean') return 'boolean'
  if (declared === 'null') return 'null'
  if (declared === 'array') return arrayType({ schema, depth: props.depth })
  if (declared === 'object') return objectType({ schema, depth: props.depth })

  const ref = schema.$ref
  if (typeof ref === 'string') return `unknown /* ${ref} */`

  return 'unknown'
}

/**
 * Build the project-facing declaration from the Zod schemas Agent Center
 * validates with. The output is committed as `packages/schemas/define.d.ts`
 * and `tests/projectSchemaContract.test.ts` fails when it is stale.
 */
export function buildContractDeclaration(): string {
  const header = [
    '/**',
    ' * The authoring contract for Agent Center project files.',
    ' *',
    ' * This file is generated from the Zod schemas in `src/schemas/` by',
    ' * `npm run contracts:generate`. Do not edit it by hand.',
    ' *',
    ' * Agent Center parses configs and feature definitions statically and never',
    ' * executes them, so these types exist only for TypeScript, editors, and type',
    ' * checks in the project that owns those files.',
    ' */',
  ]
  const types = contractTypes.map((entry) => {
    const schema = entry.schema.toJSONSchema({
      io: 'input',
      unrepresentable: 'any',
    }) as JsonSchema
    return `export type ${entry.name} = ${schemaType({ schema, depth: 0 })}`
  })
  const functions = contractFunctions.map((entry) => {
    const description =
      entry.name === 'defineAgentCenterConfig'
        ? [
            '/**',
            ' * Marks a declarative project config for Agent Center. The helper returns',
            ' * its argument unchanged; Agent Center reads the object literal, not the call.',
            ' */',
          ]
        : [
            '/**',
            ' * Marks a declarative definition for Agent Center. The helper returns its',
            ' * argument unchanged; Agent Center reads the object literal, not the call.',
            ' */',
          ]
    return [
      ...description,
      `export function ${entry.name}(props: ${entry.input}): ${entry.input}`,
    ].join('\n')
  })
  return `${header.join('\n')}\n\n${types.join('\n\n')}\n\n${functions.join('\n\n')}\n`
}

const outputFile = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'packages',
  'schemas',
  'define.d.ts',
)

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const declaration = buildContractDeclaration()
  await writeFile(outputFile, declaration, 'utf8')
  console.log(`Wrote ${outputFile}`)
}
