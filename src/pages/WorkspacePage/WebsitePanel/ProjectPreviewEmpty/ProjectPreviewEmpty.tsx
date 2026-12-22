import { GlobeIcon } from 'lucide-react'
import { EmptyState } from '../../../../components/ui/Ui'
import { Button } from '../../../../components/ui/button'
import { withAgentCenterParams } from '@agent-center/utils/navigation/agentFeatureUrl/agentFeatureUrl'
import {
  PreviewScriptPicker,
  type PreviewScriptOption,
} from '@agent-center/modules/workspace/ui/PreviewScriptPicker/PreviewScriptPicker'

export function ProjectPreviewEmpty(props: {
  scripts?: PreviewScriptOption[]
  onSaved: (script: string) => void
}) {
  return (
    <EmptyState
      className='h-full border-0 bg-transparent'
      icon={<GlobeIcon />}
      title={props.scripts ? 'Set up the browser preview' : 'No app to preview yet'}
      body={
        props.scripts
          ? 'Choose the package.json script that runs your development server.'
          : 'The browser preview becomes available when this project has a development server.'
      }
      action={
        props.scripts ? (
          <div className='flex flex-wrap items-start justify-center gap-2'>
            <PreviewScriptPicker
              scripts={props.scripts}
              current={null}
              onSaved={props.onSaved}
            />
            <Button
              variant='ghost'
              size='sm'
              onClick={() => {
                window.location.hash = withAgentCenterParams(
                  '#/agent-center/settings/config',
                )
                window.dispatchEvent(
                  new CustomEvent('workspace-show-panel', { detail: 'settings' }),
                )
              }}
            >
              Open project settings
            </Button>
          </div>
        ) : (
          <Button
            variant='outline'
            onClick={() =>
              window.dispatchEvent(
                new CustomEvent('workspace-show-panel', { detail: 'files' }),
              )
            }
          >
            Browse files
          </Button>
        )
      }
    />
  )
}
