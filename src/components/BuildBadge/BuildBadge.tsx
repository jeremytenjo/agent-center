import { Badge } from '../ui/badge'
import { useHostView } from '../../hooks/useHostView/useHostView'

/** Marks Agent Center Preview in the title bar, so it is never mistaken for Agent Center. */
export function BuildBadge() {
  const { data } = useHostView()
  if (data?.build !== 'dev') return null
  return (
    <Badge
      variant='warning'
      className='[app-region:no-drag]'
      title='Agent Center Preview runs live from this checkout and shares your data with Agent Center.'
    >
      Preview
    </Badge>
  )
}
