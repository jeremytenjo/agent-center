import { useState } from 'react'

import type { RecipeExample } from '../../../../schemas/recipe.schema'
import { cn } from '../../../../lib/utils'
import { Badge } from '../../../../components/ui/badge'
import { RecipeMarkdown } from '../RecipeMarkdown/RecipeMarkdown'

/**
 * The recipe's invented example runs, shown as a small conversation with dots
 * to flip between them.
 */
export function RecipeExamples(props: { examples: RecipeExample[] }) {
  const [index, setIndex] = useState(0)
  const example = props.examples[Math.min(index, props.examples.length - 1)]
  if (!example) return null
  return (
    <div className='flex flex-col gap-3'>
      <div className='flex flex-col gap-3 rounded-xl bg-muted/40 p-4 ring-1 ring-foreground/10'>
        {example.title ? (
          <p className='text-xs font-medium text-muted-foreground'>{example.title}</p>
        ) : null}
        {example.you ? (
          <p className='max-w-[85%] self-end rounded-lg bg-secondary px-3 py-2 text-sm text-pretty'>
            {example.you}
          </p>
        ) : null}
        <RecipeMarkdown text={example.body} className='text-sm' />
        {example.card ? (
          <div className='flex flex-col gap-2 rounded-lg bg-card p-3 ring-1 ring-foreground/10'>
            <p className='text-sm font-medium'>{example.card}</p>
            {example.options.length ? (
              <div className='flex flex-wrap gap-2'>
                {example.options.map((option) => (
                  <Badge key={option} variant='outline'>
                    {option}
                  </Badge>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
      {props.examples.length > 1 ? (
        <div className='flex justify-center gap-1' role='tablist' aria-label='Examples'>
          {props.examples.map((item, position) => (
            <button
              key={`${item.title ?? 'example'}-${position}`}
              type='button'
              role='tab'
              aria-selected={position === index}
              aria-label={`Example ${position + 1}`}
              onClick={() => setIndex(position)}
              className='flex size-6 items-center justify-center outline-none focus-visible:ring-3 focus-visible:ring-ring/50'
            >
              <span
                className={cn(
                  'size-1.5 rounded-full bg-muted-foreground/40',
                  position === index && 'bg-foreground',
                )}
              />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}
