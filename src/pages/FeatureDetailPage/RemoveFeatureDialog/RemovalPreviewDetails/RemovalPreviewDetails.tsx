import type { ReactNode } from 'react'

import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import type { RemovalPreview } from '../../featureDetailTypes/featureDetailTypes'

type RemovalBranch = RemovalPreview['branches'][number]

/** The branches, unmerged commits, and worktree changes a feature removal deletes. */
export function RemovalPreviewDetails(props: { preview: RemovalPreview }) {
  const { branches, worktrees } = props.preview
  return (
    <div className='flex max-h-64 flex-col gap-3 overflow-auto text-sm'>
      <PreviewGroup
        title='Branches'
        empty={branches.length === 0 ? 'No local feature branches.' : null}
      >
        {branches.map((branch) => (
          <li key={branch.name}>
            <span className='break-all font-mono'>{branch.name}</span>
            <BranchCommits branch={branch} />
          </li>
        ))}
      </PreviewGroup>
      <PreviewGroup
        title='Worktrees'
        empty={worktrees.length === 0 ? 'No feature worktrees.' : null}
      >
        {worktrees.map((worktree) => (
          <li key={worktree.path}>
            <span className='break-all font-mono'>{worktree.path}</span>
            {worktree.changes.length ? (
              <ul className='pl-4 text-muted-foreground'>
                {worktree.changes.map((change, index) => (
                  <li key={`${index}-${change}`} className='break-all font-mono'>
                    {change}
                  </li>
                ))}
              </ul>
            ) : (
              <p className='text-muted-foreground'>No tracked or untracked changes.</p>
            )}
          </li>
        ))}
      </PreviewGroup>
      <p className='text-muted-foreground'>
        Ignored files in these worktrees will also be deleted. Changes already on local
        main are retained.
      </p>
    </div>
  )
}

function PreviewGroup(props: {
  title: string
  empty: string | null
  children: ReactNode
}) {
  return (
    <div>
      <strong>{props.title}</strong>
      {props.empty ? (
        <p className='text-muted-foreground'>{props.empty}</p>
      ) : (
        <ul className='flex flex-col gap-2'>{props.children}</ul>
      )}
    </div>
  )
}

function BranchCommits(props: { branch: RemovalBranch }) {
  const { unmergedCommits, changedFiles } = props.branch
  if (unmergedCommits === null)
    return (
      <ErrorMessage
        className='mt-1'
        message='Local main is unavailable; unmerged commits cannot be determined.'
      />
    )
  if (!unmergedCommits.length)
    return (
      <p className='text-muted-foreground'>
        No commits unique to this branch relative to local main.
      </p>
    )
  return (
    <>
      <p>Unmerged commits:</p>
      <ul className='pl-4 text-muted-foreground'>
        {unmergedCommits.map((commit) => (
          <li key={commit}>{commit}</li>
        ))}
      </ul>
      <p>Changed files:</p>
      <ul className='pl-4 text-muted-foreground'>
        {changedFiles?.map((file) => (
          <li key={file} className='break-all font-mono'>
            {file}
          </li>
        ))}
      </ul>
    </>
  )
}
