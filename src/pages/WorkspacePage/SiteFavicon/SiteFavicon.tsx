import { useEffect, useState } from 'react'
import { GlobeIcon } from 'lucide-react'

import { safeFavicon } from '@agent-center/modules/browser/lib/browserHistory/browserHistory'

export function SiteFavicon(props: { favicon?: string }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [props.favicon])
  const source = safeFavicon(props.favicon)
  if (!source || failed)
    return (
      <GlobeIcon aria-hidden='true' className='size-4 shrink-0 text-muted-foreground' />
    )
  return (
    <img
      src={source}
      alt=''
      className='size-4 shrink-0 rounded-sm'
      onError={() => setFailed(true)}
    />
  )
}
