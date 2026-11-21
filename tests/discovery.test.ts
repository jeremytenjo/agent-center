import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'

import { discoverFeatures } from '../src/core/features/discoverFeatures/discoverFeatures'
import { loadFeatureDefinition } from '../src/core/loading/loadFeatureDefinition/loadFeatureDefinition'
import { FeatureManagerError } from '../src/core/errors/FeatureManagerError'

import { baseFeatureInput, createTempRepository, FIXED_TIME } from './helpers/fixtures'

test('discovers a valid feature from features/<id>/feature.ts', async () => {
  const fixture = await createTempRepository()
  try {
    const result = await discoverFeatures({ root: fixture.root })
    assert.equal(result.invalid.length, 0)
    assert.equal(result.features.length, 1)
    assert.equal(result.features[0].id, fixture.featureId)
    assert.equal(result.features[0].tasks[0].id, 'T-01')
  } finally {
    await fixture.cleanup()
  }
})

test('discovers split TypeScript definitions with local imports', async () => {
  const fixture = await createTempRepository()
  try {
    const featureDirectory = join(fixture.root, 'features', fixture.featureId)
    const feature = fixture.feature
    await writeFile(
      join(featureDirectory, 'discovery.ts'),
      `export const discovery = ${JSON.stringify(feature.discovery, null, 2)}\n`,
      'utf8',
    )
    await writeFile(
      join(featureDirectory, 'feature.ts'),
      `import { defineFeature } from '@feature-manager/schemas/define'
import { discovery } from './discovery'

export const title = 'Split Feature'

export default defineFeature({
  id: '${fixture.featureId}',
  title,
  status: 'ready',
  description: 'Split definitions load through the static parser.',
  discovery,
  requirements: ${JSON.stringify(feature.requirements)},
  acceptanceCriteria: ${JSON.stringify(feature.acceptanceCriteria)},
  screens: ${JSON.stringify(feature.screens)},
  flows: ${JSON.stringify(feature.flows)},
  tasks: ${JSON.stringify(feature.tasks)},
  rubrics: ${JSON.stringify(feature.rubrics)},
  evaluations: ${JSON.stringify(feature.evaluations)},
  productionEvaluations: [],
  decisions: [],
})
`,
      'utf8',
    )
    const loaded = await loadFeatureDefinition({
      featuresRoot: join(fixture.root, 'features'),
      featureId: fixture.featureId,
    })
    assert.equal(loaded.diagnostics.length, 0)
    assert.equal(loaded.feature?.title, 'Split Feature')
    assert.equal(loaded.feature?.discovery.problem, feature.discovery.problem)
  } finally {
    await fixture.cleanup()
  }
})

test('reports invalid schemas and invalid feature directories without crashing discovery', async () => {
  const fixture = await createTempRepository()
  try {
    const brokenDirectory = join(fixture.root, 'features', 'broken-feature')
    await mkdir(brokenDirectory, { recursive: true })
    await writeFile(
      join(brokenDirectory, 'feature.ts'),
      `import { defineFeature } from '@feature-manager/schemas/define'
export default defineFeature({ id: 'broken-feature', title: 'Broken', status: 'not-a-status' })
`,
      'utf8',
    )
    const result = await discoverFeatures({ root: fixture.root })
    assert.equal(result.features.length, 1)
    assert.equal(result.invalid.length, 1)
    assert.equal(result.invalid[0].featureId, 'broken-feature')
    assert.match(result.invalid[0].diagnostics[0].message, /schema validation/i)
  } finally {
    await fixture.cleanup()
  }
})

test('prevents feature directory traversal outside the features root', async () => {
  const fixture = await createTempRepository()
  try {
    await assert.rejects(
      () =>
        loadFeatureDefinition({
          featuresRoot: join(fixture.root, 'features'),
          featureId: '../outside',
        }),
      (error: unknown) =>
        error instanceof FeatureManagerError &&
        ['E_INVALID_ARGUMENTS', 'E_REPOSITORY_BOUNDARY'].includes(error.code),
    )
  } finally {
    await fixture.cleanup()
  }
})

test('the static loader never executes top-level or expression side effects', async () => {
  const fixture = await createTempRepository()
  try {
    const featureDirectory = join(fixture.root, 'features', fixture.featureId)
    const feature = fixture.feature
    await writeFile(
      join(featureDirectory, 'feature.ts'),
      `import { defineFeature } from '@feature-manager/schemas/define'

;(globalThis as { __featureManagerExecuted?: boolean }).__featureManagerExecuted = true

export default defineFeature({
  id: '${fixture.featureId}',
  title: 'Unsafe Attempt',
  status: 'ready',
  description: 'This definition tries to execute code.',
  discovery: ${JSON.stringify(feature.discovery)},
  requirements: [],
  acceptanceCriteria: [],
  screens: [],
  flows: [],
  tasks: [],
  rubrics: [],
  evaluations: [],
  productionEvaluations: [],
  decisions: [],
})
`,
      'utf8',
    )
    const loaded = await loadFeatureDefinition({
      featuresRoot: join(fixture.root, 'features'),
      featureId: fixture.featureId,
    })
    assert.equal(
      (globalThis as { __featureManagerExecuted?: boolean }).__featureManagerExecuted,
      undefined,
    )
    assert.ok(loaded.diagnostics.some((diagnostic) => diagnostic.code === 'FM100'))
  } finally {
    await fixture.cleanup()
  }
})

test('rejects non-declarative expressions with actionable diagnostics', async () => {
  const fixture = await createTempRepository()
  try {
    const featureDirectory = join(fixture.root, 'features', fixture.featureId)
    await writeFile(
      join(featureDirectory, 'feature.ts'),
      `import { defineFeature } from '@feature-manager/schemas/define'
import { readFileSync } from 'node:fs'

export default defineFeature({
  id: '${fixture.featureId}',
  title: 'Unsafe',
  status: 'ready',
  description: readFileSync('/etc/passwd', 'utf8'),
  discovery: { problem: 'x', targetUsers: ['x'], desiredOutcome: 'x' },
})
`,
      'utf8',
    )
    const loaded = await loadFeatureDefinition({
      featuresRoot: join(fixture.root, 'features'),
      featureId: fixture.featureId,
    })
    assert.equal(loaded.feature, null)
    assert.ok(
      loaded.diagnostics.some(
        (diagnostic) => diagnostic.code === 'FM101' || diagnostic.code === 'FM100',
      ),
    )
  } finally {
    await fixture.cleanup()
  }
})

test('loads a generated example fixture with no diagnostics', async () => {
  const fixture = await createTempRepository()
  try {
    const result = await loadFeatureDefinition({
      featuresRoot: join(fixture.root, 'features'),
      featureId: fixture.featureId,
    })
    assert.equal(result.diagnostics.length, 0)
    assert.ok(result.feature)
    assert.equal(result.feature?.tasks.length, 1)
  } finally {
    await fixture.cleanup()
  }
})

test('fixtures are deterministic', () => {
  assert.equal(FIXED_TIME, '2026-01-15T12:00:00.000Z')
  assert.equal(baseFeatureInput().id, 'sample-feature')
})
