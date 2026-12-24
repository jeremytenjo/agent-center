import { GlobeIcon, MailIcon, SettingsIcon, SparklesIcon } from 'lucide-react'
import { motion } from 'motion/react'

import { WHEEL_GLOBAL_ACTIONS, type Point } from '../../../core/projectWheelTypes'

const GLOBAL_ACTION_ICONS = {
  email: MailIcon,
  'personal-assistant': SparklesIcon,
  browser: GlobeIcon,
  settings: SettingsIcon,
}

/** The Agent Center pages above the wheel, each with its key. */
export function WheelGlobalActions(props: {
  center: Point
  top: number
  reducedMotion: boolean
  onAction: (actionId: string) => void
}) {
  return (
    <div
      role='group'
      aria-label='Agent Center pages'
      className='absolute z-10 flex -translate-x-1/2 items-center gap-2'
      style={{ left: props.center.x, top: props.top }}
    >
      {WHEEL_GLOBAL_ACTIONS.map((action) => {
        const Icon = GLOBAL_ACTION_ICONS[action.page]
        const key = action.key.slice(-1)
        return (
          <motion.button
            key={action.id}
            initial='idle'
            animate='idle'
            whileHover='highlight'
            whileFocus='highlight'
            type='button'
            data-wheel-action=''
            aria-keyshortcuts={key}
            title={`${action.label} (${key})`}
            onClick={() => props.onAction(action.id)}
            className='group relative flex h-[76px] min-w-28 flex-col items-center justify-center gap-1.5 overflow-hidden rounded-xl border border-border bg-card/95 px-4 text-xs font-medium text-foreground/75 shadow-md hover:border-info/40 hover:text-foreground focus-visible:border-info/40 focus-visible:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none'
          >
            {/* Gradients don't transition, so the hover fades an overlay in. */}
            <motion.span
              aria-hidden='true'
              className='pointer-events-none absolute inset-0 bg-linear-to-t from-info/25 via-info/10 to-transparent'
              variants={{ idle: { opacity: 0 }, highlight: { opacity: 1 } }}
              transition={{ duration: props.reducedMotion ? 0 : 0.15, ease: 'easeOut' }}
            />
            <span className='relative flex size-9 items-center justify-center rounded-[10px] bg-muted group-hover:bg-info/15 group-focus-visible:bg-info/15'>
              <Icon
                aria-hidden='true'
                className='size-4.5 text-muted-foreground group-hover:text-foreground group-focus-visible:text-foreground'
              />
            </span>
            <span className='relative text-center whitespace-nowrap'>{action.label}</span>
          </motion.button>
        )
      })}
    </div>
  )
}
