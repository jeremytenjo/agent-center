import { Badge } from '@agent-center/components/ui/badge'
import { useHostView } from '@agent-center/modules/hostUpdate/lib'

/** Marks Agent Center Preview in the title bar, so it is never mistaken for Agent Center. */
export function BuildBadge() {
  const { data } = useHostView()
  if (data?.build !== 'dev') return null
  return (
    <Badge
      variant='warning'
      className='[app-region:no-drag] max-[480px]:size-5 max-[480px]:px-0'
      title='Agent Center Preview runs live from this checkout and shares your data with Agent Center.'
    >
      <span>
        P<span className='max-[480px]:sr-only'>review</span>
      </span>
    </Badge>
  )
}
