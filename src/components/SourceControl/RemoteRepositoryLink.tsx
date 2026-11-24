import {
  siBitbucket,
  siCodeberg,
  siForgejo,
  siGitea,
  siGithub,
  siGitlab,
  siSourcehut,
  type SimpleIcon,
} from 'simple-icons'
import { GlobeIcon } from 'lucide-react'

import type { GitRemoteHost, GitRemoteLink } from '../../lib/gitRemote/gitRemote'
import { Button } from '../ui/button'

const hostIcons: Partial<Record<GitRemoteHost, SimpleIcon>> = {
  github: siGithub,
  gitlab: siGitlab,
  bitbucket: siBitbucket,
  codeberg: siCodeberg,
  gitea: siGitea,
  forgejo: siForgejo,
  sourcehut: siSourcehut,
}

const hostLabels: Record<GitRemoteHost, string> = {
  github: 'GitHub',
  gitlab: 'GitLab',
  bitbucket: 'Bitbucket',
  codeberg: 'Codeberg',
  gitea: 'Gitea',
  forgejo: 'Forgejo',
  sourcehut: 'SourceHut',
  'azure-devops': 'Azure DevOps',
  generic: '',
}

function GitHostIcon(props: { host: GitRemoteHost }) {
  const icon = hostIcons[props.host]
  if (!icon) return <GlobeIcon aria-hidden='true' className='size-4' />
  return (
    <svg aria-hidden='true' className='size-4 fill-current' viewBox='0 0 24 24'>
      <path d={icon.path} />
    </svg>
  )
}

export function RemoteRepositoryLink(props: { link: GitRemoteLink }) {
  const hostLabel = hostLabels[props.link.host] || props.link.hostname
  const onBranch =
    Boolean(props.link.branch) && props.link.branchUrl !== props.link.repositoryUrl
  const label = onBranch
    ? `Open ${props.link.branch} on ${hostLabel}`
    : `Open repository on ${hostLabel}`
  return (
    <Button asChild variant='ghost' size='icon-sm'>
      <a
        href={props.link.branchUrl}
        target='_blank'
        rel='noopener noreferrer'
        aria-label={label}
        title={label}
      >
        <GitHostIcon host={props.link.host} />
      </a>
    </Button>
  )
}
