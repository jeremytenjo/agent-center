import { createPortal } from 'react-dom'
import { ErrorState } from '../../components/ui/Ui'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../../components/ui/alert-dialog'
import { SetupProviderDialog } from '../../components/ProjectSetup/SetupProviderDialog/SetupProviderDialog'
import { revalidateProviderUsage } from '../../hooks/useProviderUsage/useProviderUsage'
import { AgentModelsSkeleton } from './AgentModelsSkeleton/AgentModelsSkeleton'
import { useAgentModelsModel } from './useAgentModelsModel/useAgentModelsModel'
import { type AgentModelsPageProps } from './useAgentModelsModel/useAgentModelsModel'
import { deriveAgentModelsView } from './deriveAgentModelsView/deriveAgentModelsView'
import { RemoveProviderDialog } from './RemoveProviderDialog/RemoveProviderDialog'
import { ModelDialog } from './ModelDialog/ModelDialog'
import { ProviderGroupsPanel } from './ProviderGroupsPanel/ProviderGroupsPanel'
import { DefaultsSection } from './DefaultsSection/DefaultsSection'

export type { AgentModelsPageProps } from './useAgentModelsModel/useAgentModelsModel'

export function AgentModelsPage(props: AgentModelsPageProps = {}) {
  const model = useAgentModelsModel(props)
  const {
    owner,
    scope,
    settings,
    error,
    deleteTarget,
    setDeleteTarget,
    actionError,
    availableErrors,
    availableLoading,
    connectProvider,
    setConnectProvider,
    view,
    load,
    remove,
  } = model

  // Defaults only make sense once a provider supplies models to choose from.
  if (view === 'defaults' && settings && settings.configuredProviders.length === 0)
    return null
  if (!settings && error)
    return <ErrorState message={error} onRetry={() => void load()} />
  if (!settings) return <AgentModelsSkeleton view={view} />
  const page = deriveAgentModelsView({ ...model, settings })
  const { addProviderControl } = page

  return (
    <div className='flex flex-col gap-6'>
      {view === 'ai-providers' ? (
        <>
          <header className='flex flex-wrap items-center justify-between gap-4'>
            <div className='flex flex-col gap-1'>
              <h2 className='text-lg font-semibold tracking-tight'>AI providers</h2>
              <p className='text-sm text-foreground/75'>
                {scope === 'global'
                  ? 'Provider accounts and models shared across projects.'
                  : `Configure provider accounts and models for ${owner}.`}
              </p>
            </div>
            {props.headerActionsTarget
              ? createPortal(addProviderControl, props.headerActionsTarget)
              : addProviderControl}
          </header>
          <SetupProviderDialog
            provider={connectProvider}
            onOpenChange={(open) => {
              if (!open) setConnectProvider(null)
            }}
            onChanged={() => {
              void load()
              revalidateProviderUsage()
              window.dispatchEvent(new Event('agent-models-changed'))
            }}
            onConnected={() => setConnectProvider(null)}
          />
        </>
      ) : null}
      {error ? (
        <p role='alert' className='text-sm text-destructive'>
          {error}
        </p>
      ) : null}
      {actionError ? (
        <p role='alert' className='text-sm text-destructive'>
          {actionError}
        </p>
      ) : null}
      {view === 'ai-providers' && availableLoading ? (
        <p className='text-xs text-muted-foreground'>
          Loading models offered by each provider…
        </p>
      ) : null}
      {view === 'ai-providers' && availableErrors.all ? (
        <p role='alert' className='text-sm text-destructive'>
          {availableErrors.all}
        </p>
      ) : null}
      {view === 'defaults' ? <DefaultsSection model={page} /> : null}
      {view === 'ai-providers' ? <ProviderGroupsPanel model={page} /> : null}

      <ModelDialog model={page} />

      <RemoveProviderDialog model={page} />

      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleteTarget?.label}?</AlertDialogTitle>
            <AlertDialogDescription>
              The model is removed from {owner}. Its saved API key is removed from this
              model in {owner}. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void remove()}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
