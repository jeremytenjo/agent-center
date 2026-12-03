import { ingestExternalHook } from '../../core/activity/externalActivity/ingestExternalHook/ingestExternalHook'

try {
  const id = process.argv[process.argv.indexOf('ingest') + 1]
  await ingestExternalHook({ id, includeDiagnostics: false })
} catch {
  process.exitCode = 1
}
