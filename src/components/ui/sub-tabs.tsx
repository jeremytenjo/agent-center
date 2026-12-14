import * as React from 'react'
import { Tabs, TabsContent, TabsList, TabsTrigger } from './tabs'

/**
 * Compact segmented tabs for switching views inside a page or panel, such as
 * Table and Board. The selected tab's background slides between options.
 */
const SubTabs = Tabs

function SubTabsList(
  props: Omit<React.ComponentProps<typeof TabsList>, 'variant' | 'animated'>,
) {
  return <TabsList variant='default' animated {...props} />
}

const SubTabsTrigger = TabsTrigger
const SubTabsContent = TabsContent

export { SubTabs, SubTabsList, SubTabsTrigger, SubTabsContent }
