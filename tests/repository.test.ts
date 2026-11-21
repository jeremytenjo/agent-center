import assert from 'node:assert/strict'
import { mkdir, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'

import { comparePlanToRepository } from '../src/core/repositories/repositoryScanner/comparePlanToRepository/comparePlanToRepository'
import {
  resolveRepositoryPath,
  scanRepository,
} from '../src/core/repositories/repositoryScanner/scanRepository/scanRepository'
import { FeatureManagerError } from '../src/core/errors/FeatureManagerError'

import { baseFeatureInput, createTempRepository } from './helpers/fixtures'

test('scans actual files, TypeScript imports, and exported names', async () => {
  const fixture = await createTempRepository()
  try {
    await mkdir(join(fixture.root, 'app'), { recursive: true })
    await mkdir(join(fixture.root, 'components', 'B'), { recursive: true })
    await writeFile(
      join(fixture.root, 'app', 'A.tsx'),
      `import { B } from '../components/B/B'\nimport { useState } from 'react'\nexport function A() { return <B /> }\n`,
      'utf8',
    )
    await writeFile(
      join(fixture.root, 'components', 'B', 'B.tsx'),
      `export function B() { return null }\n`,
      'utf8',
    )
    const scan = await scanRepository({ root: fixture.root, paths: ['app/A.tsx'] })
    const file = scan.files.find((candidate) => candidate.path === 'app/A.tsx')
    assert.ok(file?.exists)
    assert.deepEqual(file?.exportedNames, ['A'])
    assert.ok(file?.imports.some((entry) => entry.resolvedPath === 'components/B/B.tsx'))
    assert.ok(scan.files.some((candidate) => candidate.path === 'components/B/B.tsx'))
    assert.ok(scan.unplannedFiles.includes('components/B/B.tsx'))
    assert.ok(scan.directories.includes('app'))
    assert.ok(scan.directories.includes('components'))
  } finally {
    await fixture.cleanup()
  }
})

test('rejects repository paths outside the configured root', async () => {
  const fixture = await createTempRepository()
  try {
    await assert.rejects(
      () => resolveRepositoryPath({ root: fixture.root, path: '../outside.ts' }),
      (error: unknown) =>
        error instanceof FeatureManagerError && error.code === 'E_REPOSITORY_BOUNDARY',
    )
    await assert.rejects(
      () => scanRepository({ root: fixture.root, paths: ['/etc/passwd'] }),
      (error: unknown) =>
        error instanceof FeatureManagerError && error.code === 'E_REPOSITORY_BOUNDARY',
    )
  } finally {
    await fixture.cleanup()
  }
})

test('rejects symlinks that resolve outside the repository', async () => {
  const fixture = await createTempRepository()
  try {
    await mkdir(join(fixture.root, 'src'), { recursive: true })
    await writeFile(
      join(fixture.root, '..', 'outside-target.ts'),
      'export const secret = 1\n',
      'utf8',
    )
    await symlink(
      join(fixture.root, '..', 'outside-target.ts'),
      join(fixture.root, 'src', 'link.ts'),
    )
    await assert.rejects(
      () => scanRepository({ root: fixture.root, paths: ['src/link.ts'] }),
      (error: unknown) =>
        error instanceof FeatureManagerError && error.code === 'E_REPOSITORY_BOUNDARY',
    )
  } finally {
    await fixture.cleanup()
  }
})

test('compares planned create, modify, reuse, and unplanned dependency signals', async () => {
  const fixture = await createTempRepository()
  try {
    await mkdir(join(fixture.root, 'src'), { recursive: true })
    await writeFile(
      join(fixture.root, 'src', 'existing.ts'),
      `import { dep } from './dep'\nexport const existing = dep\n`,
      'utf8',
    )
    await writeFile(join(fixture.root, 'src', 'dep.ts'), 'export const dep = 1\n', 'utf8')

    const feature = {
      ...fixture.feature,
      tasks: [
        {
          ...fixture.feature.tasks[0],
          files: [
            { path: 'src/new.ts', operation: 'create', imports: [] },
            { path: 'src/existing.ts', operation: 'create', imports: [] },
          ],
        },
        {
          ...fixture.feature.tasks[0],
          id: 'T-02',
          title: 'Second task',
          files: [
            { path: 'src/missing.ts', operation: 'modify', imports: [] },
            { path: 'components/Missing.tsx', operation: 'reuse', imports: [] },
          ],
        },
      ],
    } as typeof fixture.feature

    const scan = await scanRepository({
      root: fixture.root,
      paths: feature.tasks.flatMap((task) => task.files.map((file) => file.path)),
    })
    const result = comparePlanToRepository({ feature, scan })
    const statuses = new Map(
      result.comparison.plannedFiles.map((file) => [file.path, file.status]),
    )
    assert.equal(statuses.get('src/new.ts'), 'expected')
    assert.equal(statuses.get('src/existing.ts'), 'unexpected_present')
    assert.equal(statuses.get('src/missing.ts'), 'missing')
    assert.equal(statuses.get('components/Missing.tsx'), 'missing')
    assert.ok(result.findings.some((finding) => finding.code === 'FM221'))
    assert.ok(result.findings.some((finding) => finding.code === 'FM222'))
    assert.ok(result.findings.some((finding) => finding.code === 'FM208'))
    assert.ok(result.findings.some((finding) => finding.code === 'FM232'))
  } finally {
    await fixture.cleanup()
  }
})

test('builds a bounded architecture graph with planned and actual nodes', async () => {
  const fixture = await createTempRepository()
  try {
    await mkdir(join(fixture.root, 'src'), { recursive: true })
    await writeFile(
      join(fixture.root, 'src', 'one.ts'),
      `import { two } from './two'\nexport const one = two\n`,
      'utf8',
    )
    await writeFile(join(fixture.root, 'src', 'two.ts'), 'export const two = 2\n', 'utf8')
    const feature = {
      ...fixture.feature,
      tasks: [
        {
          ...fixture.feature.tasks[0],
          files: [
            {
              path: 'src/one.ts',
              operation: 'modify',
              imports: ['src/two.ts'],
            },
            { path: 'src/two.ts', operation: 'reuse', imports: [] },
          ],
        },
      ],
    } as typeof fixture.feature
    const scan = await scanRepository({
      root: fixture.root,
      paths: feature.tasks.flatMap((task) => task.files.map((file) => file.path)),
    })
    const result = comparePlanToRepository({ feature, scan })
    assert.ok(result.architecture.nodes.some((node) => node.path === 'src/one.ts'))
    assert.ok(
      result.architecture.edges.some(
        (edge) => edge.source === 'src/one.ts' && edge.target === 'src/two.ts',
      ),
    )
  } finally {
    await fixture.cleanup()
  }
})

test('base feature fixture is used by repository tests', () => {
  assert.equal(baseFeatureInput().tasks!.length, 1)
})

test('missing reused files block plan approval through repository findings', async () => {
  const { approvePlan } = await import('../src/core/approvals/approvePlan/approvePlan')
  const { FeatureManagerError } = await import('../src/core/errors/FeatureManagerError')
  const fixture = await createTempRepository({ approved: false })
  try {
    const feature = {
      ...fixture.feature,
      tasks: [
        {
          ...fixture.feature.tasks[0],
          files: [{ path: 'components/Missing.tsx', operation: 'reuse', imports: [] }],
        },
      ],
    } as typeof fixture.feature
    const scan = await scanRepository({
      root: fixture.root,
      paths: ['components/Missing.tsx'],
    })
    const comparison = comparePlanToRepository({ feature, scan })
    assert.throws(
      () =>
        approvePlan({
          feature,
          state: {
            schemaVersion: 1,
            featureId: fixture.featureId,
            revision: 0,
            plan: { approvedPlanVersion: null, approvals: [] },
            rubrics: { approvals: [] },
            decisions: { approvals: [], drafts: [] },
            questions: { proposals: [] },
            sectionApprovals: [],
            tasks: {},
            evaluationRuns: [],
            productionRuns: [],
            regressionCases: [],
            updatedAt: '2026-01-15T12:00:00.000Z',
          },
          planVersion: fixture.planVersion,
          approvedBy: 'Human',
          acknowledgedAssumptionIds: [],
          checklist: {
            problemUnderstood: true,
            usersIdentified: true,
            outcomeClear: true,
            worthBuilding: true,
          },
          additionalFindings: comparison.findings,
        }),
      (error: unknown) =>
        error instanceof FeatureManagerError && error.code === 'E_VALIDATION_FAILED',
    )
  } finally {
    await fixture.cleanup()
  }
})
