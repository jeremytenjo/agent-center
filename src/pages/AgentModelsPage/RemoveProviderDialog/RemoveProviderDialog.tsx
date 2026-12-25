import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../../../components/ui/alert-dialog'
import { ErrorMessage } from '../../../components/ui/ErrorMessage/ErrorMessage'
import type { AgentModelsView } from '../deriveAgentModelsView/deriveAgentModelsView'

export function RemoveProviderDialog({ model }: { model: AgentModelsView }) {
  const {
    removeProviderTarget,
    removingProvider,
    setRemoveProviderTarget,
    setRemoveProviderError,
    settings,
    owner,
    removingLastProvider,
    providerSource,
    removeProviderError,
    removeProvider,
  } = model
  return (
    <AlertDialog
      open={Boolean(removeProviderTarget)}
      onOpenChange={(open) => {
        if (!open && !removingProvider) {
          setRemoveProviderTarget(null)
          setRemoveProviderError('')
        }
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove {removeProviderTarget}?</AlertDialogTitle>
          <AlertDialogDescription>
            All{' '}
            {
              settings.models.filter(
                (model) => model.providerName === removeProviderTarget,
              ).length
            }{' '}
            models from this provider and any saved API keys are removed from {owner}.
            Existing conversations keep their model. This cannot be undone.
            {removingLastProvider
              ? providerSource?.scope === 'project' &&
                providerSource.source.type === 'own' &&
                providerSource.globalAvailable
                ? ' This is the last provider, so this project switches to the Agent Center accounts.'
                : providerSource?.source.type === 'own' ||
                    providerSource?.scope === 'global'
                  ? ` This is the last provider, so ${owner} has no providers until you add one.`
                  : ''
              : ''}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {removeProviderError ? <ErrorMessage message={removeProviderError} /> : null}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={removingProvider}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={removingProvider}
            onClick={(event) => {
              event.preventDefault()
              void removeProvider()
            }}
          >
            {removingProvider ? 'Removing…' : 'Remove provider'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
