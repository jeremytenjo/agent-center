import { CircleDotIcon, EllipsisIcon, Trash2Icon } from 'lucide-react'
import { Button } from '../../../../../../components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '../../../../../../components/ui/dropdown-menu'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '../../../../../../components/ui/tooltip'
import {
  isPostStatus,
  postStatus,
  postStatuses,
  type EditorialStatus,
} from '../../PostsHome/utils/postStatus/postStatus'

/** The post editor's "More actions" menu: set the status by hand, or remove the post. */
export function PostActionsMenu(props: {
  status?: { value: EditorialStatus; onChange: (status: EditorialStatus) => void }
  onRemove?: () => void
  canRemove?: boolean
  disabled?: boolean
}) {
  const { status } = props
  if (!status && !props.onRemove) return null
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button size='icon-sm' variant='ghost' aria-label='More post actions'>
              <EllipsisIcon />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side='bottom'>More actions</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align='end'>
        {status && (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger disabled={props.disabled}>
              <CircleDotIcon />
              Status: {postStatus({ status: status.value }).label}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuRadioGroup
                value={status.value}
                onValueChange={(value) => {
                  if (isPostStatus(value) && value !== status.value)
                    status.onChange(value)
                }}
              >
                {postStatuses.map((value) => (
                  <DropdownMenuRadioItem key={value} value={value}>
                    {postStatus({ status: value }).label}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        )}
        {status && props.onRemove && <DropdownMenuSeparator />}
        {props.onRemove && (
          <DropdownMenuItem
            variant='destructive'
            disabled={props.canRemove === false}
            onSelect={props.onRemove}
          >
            <Trash2Icon />
            Remove post
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
