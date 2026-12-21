import { useState, type ComponentProps, type ReactNode } from 'react'
import { ChevronDownIcon } from 'lucide-react'
import { cn } from 'cn'
import { Button } from './button'
import { ButtonGroup } from './button-group'
import * as Popover from './popover'

type SplitButtonSize = 'xs' | 'sm' | 'default' | 'lg'

const iconSize = {
  xs: 'icon-xs',
  sm: 'icon-sm',
  default: 'icon',
  lg: 'icon-lg',
} as const

/**
 * A primary action joined to a chevron that opens a menu of related actions.
 * `menu` renders inside a popover; pass a function to close it after a choice.
 * Without `menu` it renders the primary button alone.
 */
export function SplitButton(props: {
  children: ReactNode
  onClick: () => void
  menuLabel: string
  menu?: ReactNode | ((close: () => void) => ReactNode)
  variant?: ComponentProps<typeof Button>['variant']
  size?: SplitButtonSize
  disabled?: boolean
  title?: string
  menuAlign?: 'start' | 'center' | 'end'
  menuClassName?: string
}) {
  const [open, setOpen] = useState(false)
  const size = props.size ?? 'default'
  const button = (
    <Button
      variant={props.variant}
      size={size}
      title={props.title}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      {props.children}
    </Button>
  )
  if (props.menu === undefined) return button
  const menu =
    typeof props.menu === 'function' ? props.menu(() => setOpen(false)) : props.menu
  return (
    <ButtonGroup>
      {button}
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger asChild>
          <Button
            variant={props.variant}
            size={iconSize[size]}
            aria-label={props.menuLabel}
            title={props.menuLabel}
            disabled={props.disabled}
          >
            <ChevronDownIcon />
          </Button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            align={props.menuAlign ?? 'end'}
            sideOffset={4}
            collisionPadding={8}
            className={cn(
              'z-50 overflow-hidden rounded-xl border border-border bg-popover p-0 text-popover-foreground shadow-xl outline-none',
              props.menuClassName,
            )}
          >
            {menu}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </ButtonGroup>
  )
}
