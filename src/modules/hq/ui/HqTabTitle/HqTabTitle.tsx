import { LayoutDashboardIcon } from 'lucide-react'

import { PanelTitle } from '../../../../components/ui/PanelTitle/PanelTitle'
import { Badge } from '../../../../components/ui/Ui'
import { useApiResource } from '../../../../utils/api/useApiResource/useApiResource'
import { useTabAccessibleName } from '../../../../utils/lib/tabAccessibleName/tabAccessibleName'
import type { HqPageSummary } from '../../../../schemas/hq.schema'
import { HQ_EVENTS, type HqPagesResponse } from '../utils/hqApi/hqApi'

const countImportant = (pages: HqPageSummary[]): number =>
  pages.reduce(
    (count, page) => count + (page.important ? 1 : 0) + countImportant(page.children),
    0,
  )

/** The HQ tab's title, with a badge counting the pages marked important. */
export function HqTabTitle() {
  const { data } = useApiResource<HqPagesResponse>({
    path: '/api/hq/pages',
    events: HQ_EVENTS,
  })
  const important = data ? countImportant(data.pages) : 0
  const importantText = `${important} important page${important === 1 ? '' : 's'}`
  useTabAccessibleName({ name: important > 0 ? `HQ ${importantText}` : null })
  return (
    <PanelTitle icon={LayoutDashboardIcon} label='HQ'>
      {important > 0 ? (
        <Badge
          tone='warn'
          className='h-4 min-w-4 px-1 text-[10px] tabular-nums'
          title={importantText}
        >
          {` ${important}`}
        </Badge>
      ) : null}
    </PanelTitle>
  )
}
