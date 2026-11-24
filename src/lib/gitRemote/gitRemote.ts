export type GitRemoteHost =
  | 'github'
  | 'gitlab'
  | 'bitbucket'
  | 'codeberg'
  | 'gitea'
  | 'forgejo'
  | 'sourcehut'
  | 'azure-devops'
  | 'generic'

export type GitRemote = {
  host: GitRemoteHost
  hostname: string
  repositoryUrl: string
}

export type GitRemoteLink = GitRemote & {
  remote: string
  branch: string
  branchUrl: string
}

const knownHosts = (props: { hostname: string }): GitRemoteHost => {
  const hostname = props.hostname
  if (hostname === 'github.com' || hostname.includes('github')) return 'github'
  if (hostname === 'git.sr.ht' || hostname.endsWith('.sr.ht')) return 'sourcehut'
  if (
    hostname === 'dev.azure.com' ||
    hostname === 'ssh.dev.azure.com' ||
    hostname === 'vs-ssh.visualstudio.com' ||
    hostname.endsWith('.visualstudio.com')
  )
    return 'azure-devops'
  if (hostname === 'bitbucket.org') return 'bitbucket'
  if (hostname === 'codeberg.org') return 'codeberg'
  if (hostname === 'gitlab.com' || hostname.startsWith('gitlab.')) return 'gitlab'
  if (hostname.includes('gitlab')) return 'gitlab'
  if (hostname.includes('forgejo')) return 'forgejo'
  if (hostname.includes('gitea')) return 'gitea'
  return 'generic'
}

const normalizePath = (props: { path: string }): string =>
  props.path
    .replace(/^\/+/, '')
    .replace(/\/+$/, '')
    .replace(/\.git$/i, '')

const readRemoteParts = (props: {
  url: string
}): { hostname: string; path: string } | null => {
  const url = props.url.trim()
  if (!url) return null
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) {
    let parsed: URL
    try {
      parsed = new URL(url)
    } catch {
      return null
    }
    if (!/^(https?|ssh|git):$/i.test(parsed.protocol)) return null
    if (!parsed.hostname) return null
    const path = normalizePath({ path: parsed.pathname })
    if (!path) return null
    return { hostname: parsed.hostname.toLowerCase(), path }
  }
  // Git's scp-like syntax, for example git@github.com:owner/repo.git.
  const scp = /^(?:[^@\s/]+@)?([^:/\s]+):(?!\/\/)(.+)$/.exec(url)
  if (!scp) return null
  const hostname = scp[1].toLowerCase()
  // A dot excludes local paths such as C:\repo or ../repo.
  if (!hostname.includes('.')) return null
  const path = normalizePath({ path: scp[2] })
  if (!path) return null
  return { hostname, path }
}

const readAzureRepositoryUrl = (props: {
  hostname: string
  path: string
}): string | null => {
  if (!props.path.startsWith('v3/')) return `https://${props.hostname}/${props.path}`
  const [organization, project, repository] = props.path.slice(3).split('/')
  if (!organization || !project || !repository) return null
  return `https://dev.azure.com/${organization}/${project}/_git/${repository}`
}

const readRepositoryUrl = (props: {
  host: GitRemoteHost
  hostname: string
  path: string
}): string | null => {
  if (props.host === 'azure-devops')
    return readAzureRepositoryUrl({ hostname: props.hostname, path: props.path })
  const segments = props.path.split('/').filter(Boolean)
  if (segments.length < 2) return null
  return `https://${props.hostname}/${props.path}`
}

export function parseGitRemoteUrl(props: { url: string }): {
  remote: GitRemote | null
} {
  const parts = readRemoteParts({ url: props.url })
  if (!parts) return { remote: null }
  const host = knownHosts({ hostname: parts.hostname })
  const repositoryUrl = readRepositoryUrl({
    host,
    hostname: parts.hostname,
    path: parts.path,
  })
  if (!repositoryUrl) return { remote: null }
  return { remote: { host, hostname: parts.hostname, repositoryUrl } }
}

const readBranchPath = (props: { branch: string }): string =>
  props.branch
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/')

const readBranchUrl = (props: { remote: GitRemote; branch: string }): string => {
  const branch = props.branch.trim()
  if (!branch || branch === 'HEAD') return props.remote.repositoryUrl
  const path = readBranchPath({ branch })
  if (props.remote.host === 'github') return `${props.remote.repositoryUrl}/tree/${path}`
  if (props.remote.host === 'gitlab')
    return `${props.remote.repositoryUrl}/-/tree/${path}`
  if (props.remote.host === 'bitbucket')
    return `${props.remote.repositoryUrl}/src/${path}`
  if (
    props.remote.host === 'codeberg' ||
    props.remote.host === 'gitea' ||
    props.remote.host === 'forgejo'
  )
    return `${props.remote.repositoryUrl}/src/branch/${path}`
  if (props.remote.host === 'sourcehut')
    return `${props.remote.repositoryUrl}/tree/${path}`
  if (props.remote.host === 'azure-devops')
    return `${props.remote.repositoryUrl}?version=GB${encodeURIComponent(branch)}`
  return props.remote.repositoryUrl
}

export function buildGitRemoteLink(props: {
  remote: string
  url: string
  branch: string
}): { link: GitRemoteLink | null } {
  const parsed = parseGitRemoteUrl({ url: props.url }).remote
  if (!parsed) return { link: null }
  const branch = props.branch.trim() === 'HEAD' ? '' : props.branch.trim()
  return {
    link: {
      remote: props.remote,
      host: parsed.host,
      hostname: parsed.hostname,
      repositoryUrl: parsed.repositoryUrl,
      branch,
      branchUrl: readBranchUrl({ remote: parsed, branch: props.branch }),
    },
  }
}
