import { useId } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import { EllipsisIcon, FolderGit2Icon, FolderOpenIcon, PlusIcon } from 'lucide-react'

import { Button } from '../../../../components/ui/button'
import { cn } from 'cn'
import { FALLBACK_ACCENT } from '../../core/accentColor/accentColor'
import {
  SELECTED_GRADIENT_STOPS,
  WHEEL_DIMENSIONS,
  wheelWedges,
} from '../../core/wheelGeometry/wheelGeometry'
import { type WheelItem } from '../../core/projectWheelTypes'

/** Room around the outer ring for the wheel's backdrop disc. */
export const WHEEL_PADDING = 12
export const WHEEL_SIZE = (WHEEL_DIMENSIONS.outerRadius + WHEEL_PADDING) * 2

const CONTENT_WIDTH = 112
const CONTENT_HEIGHT = 84

function itemName(item: WheelItem): string {
  return item.kind === 'project' ? item.project.name : 'More projects'
}

/** Green while agents run, amber when a merge review waits, grey otherwise. */
function StatusDot(props: { item: WheelItem }) {
  if (props.item.kind !== 'project')
    return <span aria-hidden='true' className='size-1.5' />
  const { project } = props.item
  return (
    <span
      aria-hidden='true'
      className={cn(
        'size-1.5 rounded-full',
        project.needsAttention
          ? 'bg-warning'
          : project.runningAgents > 0
            ? 'bg-success'
            : 'bg-muted-foreground/40',
      )}
    />
  )
}

function ItemIcon(props: { item: WheelItem }) {
  const { item } = props
  return (
    <span className='flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-[10px] bg-muted'>
      {item.kind === 'project' && item.project.logo ? (
        <img src={item.project.logo} alt='' className='size-full object-contain' />
      ) : item.kind === 'project' ? (
        <FolderGit2Icon aria-hidden='true' className='size-4.5 text-muted-foreground' />
      ) : (
        <EllipsisIcon aria-hidden='true' className='size-4.5 text-muted-foreground' />
      )}
    </span>
  )
}

function Hub(props: {
  item: WheelItem | undefined
  empty: boolean
  radius: number
  title: string
  showActions: boolean
  onAddProject: () => void
  onAddExistingProject: () => void
}) {
  const { item } = props
  const detail = !item
    ? null
    : item.kind === 'project'
      ? item.project.runningAgents === 0
        ? 'No agents running'
        : `${item.project.runningAgents} agent${item.project.runningAgents === 1 ? '' : 's'} running`
      : `${item.hidden} more`
  return (
    <g>
      <circle
        r={props.radius}
        className='fill-background stroke-border'
        strokeWidth={1}
      />
      <foreignObject
        x={-props.radius}
        y={-props.radius}
        width={props.radius * 2}
        height={props.radius * 2}
        className='pointer-events-none'
      >
        <div
          aria-live='polite'
          className='flex size-full flex-col items-center justify-center gap-1 px-5 text-center'
        >
          <span className='text-[10px] font-medium tracking-[0.14em] text-muted-foreground uppercase'>
            {props.title}
          </span>
          <span
            className={cn(
              'max-w-full truncate text-sm font-semibold',
              item ? 'text-foreground' : 'text-muted-foreground',
            )}
          >
            {item ? itemName(item) : props.empty ? 'No projects yet' : 'Select a project'}
          </span>
          {detail ? (
            <span className='text-xs text-muted-foreground'>{detail}</span>
          ) : null}
          {props.showActions ? (
            <div className='pointer-events-auto mt-1 flex flex-col items-center gap-1'>
              <Button
                type='button'
                variant='outline'
                size='xs'
                data-wheel-action=''
                onClick={props.onAddProject}
              >
                <PlusIcon data-icon='inline-start' aria-hidden='true' />
                Add project
              </Button>
              <Button
                type='button'
                variant='ghost'
                size='xs'
                data-wheel-action=''
                onClick={props.onAddExistingProject}
              >
                <FolderOpenIcon data-icon='inline-start' aria-hidden='true' />
                Add existing project
              </Button>
            </div>
          ) : null}
        </div>
      </foreignObject>
    </g>
  )
}

/**
 * The wheel itself: equal wedges around a hub that names the selection. Only
 * the selected wedge takes a colour, a gradient of its project's accent that
 * grows from the center toward the wedge's outer edge. A More projects wedge
 * whose wheel is open (`expandedIndex`) keeps a fainter highlight.
 */
export function ProjectWheel(props: {
  items: WheelItem[]
  selection: number | null
  expandedIndex?: number | null
  /** The hub's heading: Switch project on the first wheel, More projects after. */
  title?: string
  /** The hub's Add project buttons, shown on the first wheel only. */
  showActions?: boolean
  accents: Record<string, string>
  onActivate: (index: number) => void
  onAddProject: () => void
  onAddExistingProject: () => void
}) {
  const reducedMotion = useReducedMotion()
  const idPrefix = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const { wedges } = wheelWedges({ count: props.items.length })
  const hubRadius = WHEEL_DIMENSIONS.innerRadius - WHEEL_DIMENSIONS.gap
  const half = WHEEL_SIZE / 2
  return (
    <svg
      role='menu'
      aria-label={props.title ?? 'Switch project'}
      width={WHEEL_SIZE}
      height={WHEEL_SIZE}
      viewBox={`${-half} ${-half} ${WHEEL_SIZE} ${WHEEL_SIZE}`}
      className='overflow-visible'
    >
      <defs>
        {wedges.map((wedge) => {
          const item = props.items[wedge.index]!
          const accent = props.accents[item.id] ?? FALLBACK_ACCENT
          return (
            <linearGradient
              key={item.id}
              id={`${idPrefix}-gradient-${wedge.index}`}
              gradientUnits='userSpaceOnUse'
              x1={wedge.gradient.x1}
              y1={wedge.gradient.y1}
              x2={wedge.gradient.x2}
              y2={wedge.gradient.y2}
            >
              {SELECTED_GRADIENT_STOPS.map((stop) => (
                <stop
                  key={stop.offset}
                  offset={stop.offset}
                  style={{ stopColor: accent, stopOpacity: stop.opacity }}
                />
              ))}
            </linearGradient>
          )
        })}
      </defs>
      <circle r={half - 1} className='fill-background/90 stroke-border' strokeWidth={1} />
      {wedges.map((wedge) => {
        const item = props.items[wedge.index]!
        const selected = props.selection === wedge.index
        const expanded = !selected && props.expandedIndex === wedge.index
        const accent = props.accents[item.id] ?? FALLBACK_ACCENT
        return (
          <g
            key={item.id}
            role='menuitem'
            aria-label={itemName(item)}
            aria-current={selected ? 'true' : undefined}
          >
            <path
              d={wedge.path}
              fillRule='evenodd'
              className='fill-card stroke-border'
              strokeWidth={1}
              onClick={() => props.onActivate(wedge.index)}
            />
            <motion.path
              d={wedge.path}
              fillRule='evenodd'
              fill={`url(#${idPrefix}-gradient-${wedge.index})`}
              strokeWidth={1.25}
              style={{ stroke: accent, strokeOpacity: 0.75 }}
              className='pointer-events-none'
              initial={false}
              animate={{ opacity: selected ? 1 : expanded ? 0.5 : 0 }}
              transition={{ duration: reducedMotion ? 0 : 0.15, ease: 'easeOut' }}
            />
            <foreignObject
              x={wedge.contentPoint.x - CONTENT_WIDTH / 2}
              y={wedge.contentPoint.y - CONTENT_HEIGHT / 2}
              width={CONTENT_WIDTH}
              height={CONTENT_HEIGHT}
              className='pointer-events-none'
            >
              <div className='flex size-full flex-col items-center justify-center gap-1.5'>
                <ItemIcon item={item} />
                <motion.span
                  className='max-w-full truncate px-1 text-xs font-medium text-foreground'
                  initial={false}
                  animate={{ opacity: selected ? 1 : 0.75 }}
                  transition={{ duration: reducedMotion ? 0 : 0.15 }}
                >
                  {itemName(item)}
                </motion.span>
                <StatusDot item={item} />
              </div>
            </foreignObject>
          </g>
        )
      })}
      <Hub
        item={props.selection === null ? undefined : props.items[props.selection]}
        empty={props.items.length === 0}
        radius={hubRadius}
        title={props.title ?? 'Switch project'}
        showActions={props.showActions ?? true}
        onAddProject={props.onAddProject}
        onAddExistingProject={props.onAddExistingProject}
      />
    </svg>
  )
}
