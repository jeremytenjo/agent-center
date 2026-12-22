import { lazy, Suspense, useState, type ComponentProps } from 'react'

// The changes panel (diff renderer and syntax themes) loads when first opened,
// not with every conversation.
const SourceControlPanel = lazy(() =>
  import('@agent-center/modules/sourceControl/ui/SourceControl/SourceControlPanel').then(
    (module) => ({
      default: module.SourceControlPanel,
    }),
  ),
)

/** A chat's Source control panel, loaded the first time it opens and kept after. */
export function LazySourceControlPanel(props: ComponentProps<typeof SourceControlPanel>) {
  const [opened, setOpened] = useState(Boolean(props.open))
  if (props.open && !opened) setOpened(true)
  return opened ? (
    <Suspense fallback={null}>
      <SourceControlPanel {...props} />
    </Suspense>
  ) : null
}
