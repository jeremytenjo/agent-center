import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  launchCommand,
  prepareDisclaimedLauncher,
} from '../desktop/appBundle/disclaimedLauncher/disclaimedLauncher'

test('launchCommand prefixes the launcher only when there is one', () => {
  assert.deepEqual(launchCommand({ launcher: null, executable: '/app', args: ['.'] }), {
    command: '/app',
    args: ['.'],
  })
  assert.deepEqual(
    launchCommand({ launcher: '/launcher', executable: '/app', args: ['.'] }),
    { command: '/launcher', args: ['/app', '.'] },
  )
})

const hasCompiler =
  process.platform === 'darwin' &&
  spawnSync('/usr/bin/xcrun', ['--find', 'clang'], { stdio: 'ignore' }).status === 0

test(
  'the launcher makes the app responsible for itself and passes its exit back',
  { skip: hasCompiler ? false : 'needs macOS and the Xcode Command Line Tools' },
  async () => {
    const directory = await mkdtemp(join(tmpdir(), 'agent-center-launcher-'))
    try {
      const { launcher } = prepareDisclaimedLauncher({ cacheDirectory: directory })
      assert.ok(launcher)
      // Prints the process macOS holds responsible for it, then exits with 7.
      await writeFile(
        join(directory, 'probe.c'),
        [
          '#include <dlfcn.h>',
          '#include <stdio.h>',
          '#include <unistd.h>',
          'int main(void) {',
          '  pid_t (*responsible)(pid_t) = (pid_t (*)(pid_t))dlsym(RTLD_DEFAULT, "responsibility_get_pid_responsible_for_pid");',
          '  printf("%d %d", getpid(), responsible ? responsible(getpid()) : -1);',
          '  return 7;',
          '}',
        ].join('\n'),
      )
      const probe = join(directory, 'probe')
      execFileSync('/usr/bin/xcrun', ['clang', '-o', probe, join(directory, 'probe.c')])
      const run = spawnSync(launcher, [probe], { encoding: 'utf8' })
      assert.equal(run.status, 7)
      const [self, responsible] = run.stdout.split(' ').map(Number)
      assert.equal(responsible, self)

      // SIGTERM reaches the app, and the launcher reports it the way a shell does.
      const sleeper = spawn(launcher, ['/bin/sleep', '30'])
      await new Promise((resolve) => setTimeout(resolve, 200))
      sleeper.kill('SIGTERM')
      const code = await new Promise<number | null>((resolve) =>
        sleeper.once('exit', (exitCode) => resolve(exitCode)),
      )
      assert.equal(code, 143)
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  },
)
