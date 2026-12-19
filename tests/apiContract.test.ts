import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

import { apiRoutes } from '../src/server/api/apiRoutes/apiRoutes'
import type { Route } from '../src/server/api/routeContext/routeContext'

/** Client code: everything that runs in the browser. */
const CLIENT_PREFIXES = [
  'src/components',
  'src/pages',
  'src/hooks',
  'src/lib',
  'src/utils',
  'src/App.tsx',
  'src/modules/content/ui',
  'src/modules/jobs/ui',
  'src/modules/hq/ui',
  'src/modules/email/ui',
]

function clientFiles(): string[] {
  return execFileSync(
    'git',
    ['ls-files', '--cached', '--others', '--exclude-standard', ...CLIENT_PREFIXES],
    {
      encoding: 'utf8',
    },
  )
    .split('\n')
    .filter((file) => /\.(ts|tsx)$/.test(file) && existsSync(file))
}

/** `/api/...` string and template literals, with `${...}` kept as a placeholder. */
function apiPaths(source: string): string[] {
  const placeholder = /\$\{(?:[^{}]|\{[^{}]*\})*\}/g
  const literals = [
    ...source.matchAll(/(['"`])(\/api\/(?:[^'"`\\$]|\$\{(?:[^{}]|\{[^{}]*\})*\})*)\1/g),
  ].map((match) => match[2]!)
  return literals.map((literal) => literal.replace(placeholder, '\u0000').split('?')[0]!)
}

function routeMatches(route: Route, pathname: string): boolean {
  if (route.path instanceof RegExp) return route.path.test(pathname)
  return (typeof route.path === 'string' ? [route.path] : route.path).includes(pathname)
}

/** Sample values that fill a template placeholder: ids in every shape the routes accept. */
function placeholderSamples(): string[] {
  const alternatives = apiRoutes.flatMap((route) =>
    route.path instanceof RegExp
      ? [...route.path.source.matchAll(/\(([a-z-]+(?:\|[a-z-]+)+)\)/g)].flatMap((match) =>
          match[1]!.split('|'),
        )
      : [],
  )
  return [
    'feature-a',
    'agent-abc',
    '00000000-0000-0000-0000-000000000000',
    'T-01',
    'D-01',
    'Q-01',
    'RUB-01',
    'RUN-1',
    'EV-01',
    'abc',
    ...new Set(alternatives),
  ]
}

function anyRouteServes(template: string, samples: string[]): boolean {
  const parts = template.split('\u0000')
  if (parts.length > 4) return true
  const fill = (index: number, built: string): boolean => {
    if (index === parts.length - 1) {
      const pathname = built + parts[index]
      // A base path such as `/api/source-control` is also joined with an action.
      return [pathname, ...samples.map((sample) => `${pathname}/${sample}`)].some(
        (candidate) => apiRoutes.some((route) => routeMatches(route, candidate)),
      )
    }
    return samples.some((sample) => fill(index + 1, built + parts[index] + sample))
  }
  return fill(0, '')
}

test('every API path the UI calls is served by a registered route', () => {
  const samples = placeholderSamples()
  // The check itself must reject a path no route serves.
  assert.equal(anyRouteServes('/api/features/\u0000/no-such-action', samples), false)
  const unserved = clientFiles().flatMap((file) =>
    apiPaths(readFileSync(file, 'utf8'))
      // A bare prefix such as `/api/` or `/api/source-control/` is joined with an action elsewhere.
      .filter((path) => !path.endsWith('/') && !path.endsWith('\u0000'))
      .filter((path) => !anyRouteServes(path, samples))
      .map((path) => `${file}: ${path.replaceAll('\u0000', '${…}')}`),
  )
  assert.deepEqual(unserved, [])
})

test('no two routes register the same method and literal path', () => {
  const seen = new Set<string>()
  const duplicates: string[] = []
  apiRoutes.forEach((route) => {
    const paths =
      route.path instanceof RegExp
        ? [route.path.source]
        : typeof route.path === 'string'
          ? [route.path]
          : route.path
    paths.forEach((path) => {
      const key = `${route.method ?? '*'} ${path}${route.when ? ' (guarded)' : ''}`
      if (seen.has(key) && !route.when) duplicates.push(key)
      seen.add(key)
    })
  })
  assert.deepEqual(duplicates, [])
})
