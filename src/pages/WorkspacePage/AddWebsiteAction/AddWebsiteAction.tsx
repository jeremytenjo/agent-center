import type { IDockviewHeaderActionsProps } from 'dockview-react'
import { useContext } from 'react'
import { AddWebsiteContext } from '../workspaceDockContext'
import { Button } from '../../../components/ui/button'
import { PlusIcon } from 'lucide-react'

export function AddWebsiteAction(props: IDockviewHeaderActionsProps) {
  const open = useContext(AddWebsiteContext)
  return (
    <Button
      variant='ghost'
      size='icon-sm'
      className='mr-1.5'
      aria-label='Add website tab'
      title='Add website tab'
      onClick={() => open({ groupId: props.group.id })}
    >
      <PlusIcon />
    </Button>
  )
}
