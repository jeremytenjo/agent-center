import { runGitSync } from '../../git/runGit/runGit'
import process from 'node:process'

function gitConfig(props: { root: string; key: string }): string | undefined {
  const result = runGitSync({ root: props.root, args: ['config', '--get', props.key] })
  return (result.ok && result.stdout) || undefined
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
