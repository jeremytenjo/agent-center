/** A unified diff with added and removed lines tinted by the status tokens. */
export function DiffLines(props: { diff: string }) {
  return (
    <pre className='max-h-72 overflow-auto rounded-lg bg-background/60 p-2 font-mono text-[11px] leading-relaxed'>
      {props.diff.split('\n').map((line, index) => {
        const tone =
          line.startsWith('+') && !line.startsWith('+++')
            ? 'text-success'
            : line.startsWith('-') && !line.startsWith('---')
              ? 'text-destructive'
              : 'text-muted-foreground'
        return (
          <div key={index} className={tone}>
            <span className='mr-2 inline-block w-7 text-right opacity-50 select-none'>
              {index + 1}
            </span>
            {line || ' '}
          </div>
        )
      })}
    </pre>
  )
}
