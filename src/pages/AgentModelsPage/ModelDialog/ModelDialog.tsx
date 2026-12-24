import { Button } from '../../../components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../components/ui/dialog'
import type { AgentModelsView } from '../deriveAgentModelsView/deriveAgentModelsView'
import {
  ConnectionFields,
  ModelFields,
  RemoveProviderSection,
} from './ModelDialogFields/ModelDialogFields'

export function ModelDialog({ model }: { model: AgentModelsView }) {
  const { dialogOpen, setDialogOpen, editing, editScope, saving, formError, save } = model
  return (
    <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
      <DialogContent className='max-h-[calc(100vh-2rem)] overflow-y-auto sm:max-w-lg'>
        <DialogHeader>
          <DialogTitle>
            {editing && editScope === 'provider'
              ? `${editing.providerName} settings`
              : editing
                ? 'Edit model'
                : 'Add model'}
          </DialogTitle>
          <DialogDescription>
            {editing && editScope === 'provider'
              ? 'Configure the connection used by all models from this provider.'
              : editing
                ? 'Update the model name and ID.'
                : 'Choose a model and configure its connection.'}
          </DialogDescription>
        </DialogHeader>
        <div className='flex flex-col gap-3'>
          {editScope === 'model' ? <ModelFields model={model} /> : null}
          {!editing || editScope === 'provider' ? (
            <ConnectionFields model={model} />
          ) : null}
          {editing && editScope === 'provider' ? (
            <RemoveProviderSection model={model} />
          ) : null}
          {formError ? (
            <p role='alert' className='text-sm text-destructive'>
              {formError}
            </p>
          ) : null}
        </div>
        <DialogFooter>
          <Button
            variant='outline'
            onClick={() => setDialogOpen(false)}
            disabled={saving}
          >
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
