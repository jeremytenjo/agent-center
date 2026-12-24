import { ContextMenu as ContextMenuPrimitive } from 'radix-ui'
import {
  ArrowUpIcon,
  GitBranchIcon,
  Loader2Icon,
  SettingsIcon,
  SparklesIcon,
  SquareIcon,
} from 'lucide-react'
import { Button } from '../../../../../components/ui/button'
import { AgentModelSelect } from '../../../../providers/ui/AgentModelSelect/AgentModelSelect'
import { withAgentCenterParams } from '../../../../../utils/navigation/agentFeatureUrl/agentFeatureUrl'
import { useHostCapability } from '../../../../../utils/host/host/hostCapabilities'
import { changedFilesLabel } from '../../../../sourceControl/lib/sourceControl/sourceControl'
import type { ComposerModel, ComposerSourceControl } from '../AgentComposer'

/** Opens source control on click; its context menu generates and pushes a commit. */
export function SourceControlButton(props: {
  sourceControl: ComposerSourceControl
  isFull: boolean
}) {
  const { isFull } = props
  return (
    <ContextMenuPrimitive.Root
      onOpenChange={(open) => {
        if (open) props.sourceControl.onRefresh?.()
      }}
    >
      <ContextMenuPrimitive.Trigger asChild>
        <Button
          type='button'
          size={isFull ? 'sm' : 'icon'}
          variant='ghost'
          className={isFull ? 'gap-1' : 'rounded-full'}
          aria-label='Source control'
          title='Source control'
          aria-busy={props.sourceControl.busy ? 'true' : undefined}
          onClick={props.sourceControl.onOpen}
        >
          {props.sourceControl.busy ? (
            <Loader2Icon className={isFull ? 'size-3.5 animate-spin' : 'animate-spin'} />
          ) : (
            <GitBranchIcon className={isFull ? 'size-3.5' : undefined} />
          )}
          {isFull ? 'Source control' : null}
        </Button>
      </ContextMenuPrimitive.Trigger>
      <ContextMenuPrimitive.Portal>
        <ContextMenuPrimitive.Content
          side='top'
          sideOffset={6}
          collisionPadding={8}
          className='z-50 min-w-[272px] rounded-xl border border-border bg-popover p-1 text-popover-foreground shadow-xl'
        >
          <ContextMenuPrimitive.Item
            // An unknown count (before the first refresh) stays enabled.
            disabled={props.sourceControl.busy || props.sourceControl.changedFiles === 0}
            onSelect={props.sourceControl.onGeneratePush}
            className='flex cursor-default items-center gap-2 rounded-lg px-2 py-2 text-sm outline-none select-none focus:bg-muted data-[disabled]:opacity-50'
          >
            <SparklesIcon
              aria-hidden='true'
              className='size-3.5 shrink-0 text-muted-foreground'
            />
            <span>Generate + Push Commit</span>
            <span className='ml-auto pl-3 text-xs tabular-nums text-muted-foreground'>
              {changedFilesLabel(props.sourceControl.changedFiles)}
            </span>
          </ContextMenuPrimitive.Item>
        </ContextMenuPrimitive.Content>
      </ContextMenuPrimitive.Portal>
    </ContextMenuPrimitive.Root>
  )
}

/** The model picker, or a way to set up a provider when no model is enabled. */
export function ComposerModelControl(props: { model: ComposerModel }) {
  const canManageProviders = useHostCapability('providerAccounts')
  const { model } = props
  if (!model.settings.models.some((item) => item.enabled))
    return canManageProviders ? (
      <Button asChild size='sm' variant='outline' className='rounded-full'>
        <a href={withAgentCenterParams('#/agent-center/settings/general')}>
          <SettingsIcon data-icon='inline-start' />
          Set up AI provider
        </a>
      </Button>
    ) : (
      <span className='px-2 text-xs text-muted-foreground'>
        Set up AI provider on Mac
      </span>
    )
  return (
    <AgentModelSelect
      className='shrink'
      models={model.settings.models}
      defaultModelId={model.settings.defaultModelId}
      modelId={model.modelId}
      providerDefaults={model.settings.providerDefaults}
      disabled={model.disabled}
      triggerRef={model.triggerRef}
      effort={model.effort}
      onEffortChange={model.onEffortChange}
      onChange={model.onChange}
    />
  )
}

export function SendOrStopButton(props: {
  isFull: boolean
  showStop: boolean
  stopping?: boolean
  sending?: boolean
  sendDisabled: boolean
  onStop?: () => void
}) {
  const { isFull } = props
  if (props.showStop)
    return (
      <Button
        type='button'
        size={isFull ? 'default' : 'icon'}
        className={isFull ? undefined : 'rounded-full'}
        aria-label='Stop agent'
        title='Stop agent'
        disabled={props.stopping}
        onClick={props.onStop}
      >
        {isFull ? (
          props.stopping ? (
            'Stopping…'
          ) : (
            'Stop'
          )
        ) : props.stopping ? (
          <Loader2Icon className='animate-spin' />
        ) : (
          <SquareIcon className='size-3.5 fill-current' />
        )}
      </Button>
    )
  return (
    <Button
      type='submit'
      size={isFull ? 'default' : 'icon'}
      className={isFull ? undefined : 'rounded-full'}
      aria-label={isFull ? undefined : 'Send message'}
      disabled={props.sendDisabled}
    >
      {isFull ? (
        'Send'
      ) : props.sending ? (
        <Loader2Icon className='animate-spin' />
      ) : (
        <ArrowUpIcon />
      )}
    </Button>
  )
}
