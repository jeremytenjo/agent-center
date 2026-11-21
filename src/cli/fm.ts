#!/usr/bin/env -S npx tsx
import { runCli } from './runCli/runCli'

const result = await runCli({
  argv: process.argv.slice(2),
  cwd: process.cwd(),
})

if (result.stdout) process.stdout.write(result.stdout)
if (result.stderr) process.stderr.write(result.stderr)
process.exitCode = result.exitCode
