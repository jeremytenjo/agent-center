import { Badge } from '../ui/badge'
import { useHostView } from '../../hooks/useHostView/useHostView'

/** Marks Agent Center Dev in the title bar, so it is never mistaken for the everyday app. */
export function BuildBadge() {
  const { data } = useHostView()
  if (data?.build !== 'dev') return null
  return (
    <Badge
      variant='warning'
      className='[app-region:no-drag]'
      title='Agent Center Dev runs live from this checkout and shares your data with the everyday app.'
    >
      Dev
    </Badge>
  )
}
