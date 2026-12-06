import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

/**
 * Starts a program with macOS "responsibility" disclaimed, then waits for it.
 *
 * macOS grants Screen Recording and Accessibility to the process responsible
 * for a launch, which is normally the app that started the chain (Raycast, a
 * terminal, VS Code). Disclaiming makes the Agent Center bundle responsible for
 * itself, so it appears by name in System Settings and its agents inherit its
 * grants. Signals are forwarded and the exit status is passed back, so
 * desktop/start.ts keeps its restart and reload codes.
 */
const launcherSource = String.raw`
#include <dlfcn.h>
#include <errno.h>
#include <signal.h>
#include <spawn.h>
#include <stdio.h>
#include <string.h>
#include <sys/wait.h>

extern char **environ;
static pid_t child = 0;

static void forward(int signal_number) {
  if (child > 0) kill(child, signal_number);
}

int main(int argc, char **argv) {
  if (argc < 2) {
    fprintf(stderr, "usage: agent-center-launcher program [args...]\n");
    return 64;
  }
  posix_spawnattr_t attributes;
  posix_spawnattr_init(&attributes);
  int (*disclaim)(posix_spawnattr_t *, int) =
    (int (*)(posix_spawnattr_t *, int))dlsym(RTLD_DEFAULT, "responsibility_spawnattrs_setdisclaim");
  if (disclaim) disclaim(&attributes, 1);
  struct sigaction action;
  memset(&action, 0, sizeof action);
  action.sa_handler = forward;
  sigaction(SIGINT, &action, NULL);
  sigaction(SIGTERM, &action, NULL);
  sigaction(SIGHUP, &action, NULL);
  int error = posix_spawn(&child, argv[1], NULL, &attributes, argv + 1, environ);
  posix_spawnattr_destroy(&attributes);
  if (error) {
    fprintf(stderr, "agent-center-launcher: %s: %s\n", argv[1], strerror(error));
    return 127;
  }
  int status = 0;
  while (waitpid(child, &status, 0) < 0) {
    if (errno != EINTR) return 1;
  }
  if (WIFEXITED(status)) return WEXITSTATUS(status);
  if (WIFSIGNALED(status)) return 128 + WTERMSIG(status);
  return 1;
}
`

/**
 * Compiles the launcher into `cacheDirectory` once per source version. Returns
 * null off macOS or when no C compiler is installed (Xcode Command Line Tools);
 * the app then starts directly and permissions stay with whatever started it.
 */
export function prepareDisclaimedLauncher(props: { cacheDirectory: string }): {
  launcher: string | null
} {
  if (process.platform !== 'darwin') return { launcher: null }
  const hash = createHash('sha256').update(launcherSource).digest('hex').slice(0, 12)
  const launcher = path.join(props.cacheDirectory, `agent-center-launcher-${hash}`)
  if (existsSync(launcher)) return { launcher }
  const source = `${launcher}.c`
  const output = `${launcher}.${process.pid}.tmp`
  try {
    mkdirSync(props.cacheDirectory, { recursive: true })
    writeFileSync(source, launcherSource)
    execFileSync('/usr/bin/xcrun', ['clang', '-O2', '-o', output, source], {
      stdio: 'pipe',
    })
    renameSync(output, launcher)
    return { launcher }
  } catch {
    rmSync(output, { force: true })
    console.warn(
      'Agent Center could not build its launcher (install the Xcode Command Line Tools with `xcode-select --install`). Screen Recording and Accessibility access will belong to the app that started Agent Center.',
    )
    return { launcher: null }
  } finally {
    rmSync(source, { force: true })
  }
}

/** The command and arguments that start `executable` through the launcher, when there is one. */
export function launchCommand(props: {
  launcher: string | null
  executable: string
  args: string[]
}): { command: string; args: string[] } {
  return props.launcher
    ? { command: props.launcher, args: [props.executable, ...props.args] }
    : { command: props.executable, args: props.args }
}
