import type { SourceControlCommit } from '../useSourceControlPanel/useSourceControlPanel'

/** Commits on the branch that the upstream does not have yet. */
export function UnpushedCommits(props: { commits: SourceControlCommit[] }) {
  if (props.commits.length === 0) return null
  return (
    <div className='border-t border-border pt-2.5'>
      <p className='pb-1 text-xs font-semibold'>Unpushed commits</p>
      <ul className='max-h-[220px] overflow-auto'>
        {props.commits.map((commit) => (
          <li
            key={commit.hash}
            className='flex items-start gap-2 border-t border-border py-2 first:border-t-0'
          >
            <code className='mt-0.5 shrink-0 font-mono text-[11px] text-muted-foreground'>
              {commit.shortHash}
            </code>
            <div className='min-w-0 flex-1'>
              <p className='truncate text-xs'>{commit.subject}</p>
              <p className='mt-0.5 truncate text-[11px] text-muted-foreground'>
                {commit.author}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
