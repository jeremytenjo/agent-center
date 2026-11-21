import { spawnSync } from 'node:child_process'
import process from 'node:process'

function gitConfig(props: { root: string; key: string }): string | undefined {
  const result = spawnSync('git', ['-C', props.root, 'config', '--get', props.key], {
    encoding: 'utf8',
  })
  if (result.error || result.status !== 0) return undefined
  const value = result.stdout.trim()
  return value || undefined
}

export function resolveGitIdentity(props: { root: string }): {
  identity: { handle: string | null }
} {
  const githubUser = gitConfig({ root: props.root, key: 'github.user' })
  const email = gitConfig({ root: props.root, key: 'user.email' })
  const name = gitConfig({ root: props.root, key: 'user.name' })
  const emailHandle = email?.includes('@') ? email.split('@')[0] : undefined
  const nameHandle = name && !/\s/.test(name) ? name : undefined
  const handle =
    githubUser ??
    nameHandle ??
    emailHandle ??
    name ??
    process.env.GITHUB_ACTOR ??
    process.env.USER ??
    null

  return { identity: { handle: handle?.trim() || null } }
}
