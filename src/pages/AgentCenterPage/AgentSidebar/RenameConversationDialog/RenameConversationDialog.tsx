import { Button } from '../../../../components/ui/button'
import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import { Input } from '../../../../components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../components/ui/dialog'
import type { AgentSidebarModel } from '../useAgentSidebarModel/useAgentSidebarModel'

export function RenameConversationDialog({ model }: { model: AgentSidebarModel }) {
  const {
    renamingConversation,
    savingConversationName,
    setRenamingConversation,
    saveConversationName,
    conversationName,
    setConversationName,
    conversationNameError,
  } = model
  return (
    <Dialog
      open={renamingConversation}
      onOpenChange={(open) => {
        if (!open && !savingConversationName) setRenamingConversation(false)
      }}
    >
      <DialogContent className='sm:max-w-md'>
        <form
          className='flex flex-col gap-4'
          onSubmit={(event) => {
            event.preventDefault()
            void saveConversationName()
          }}
        >
          <DialogHeader>
            <DialogTitle>Rename conversation</DialogTitle>
            <DialogDescription>
              Give this conversation a name you will recognise in the list.
            </DialogDescription>
          </DialogHeader>
          <Input
            aria-label='Conversation name'
            autoFocus
            maxLength={120}
            value={conversationName}
            disabled={savingConversationName}
            onChange={(event) => setConversationName(event.target.value)}
          />
          {conversationNameError ? (
            <ErrorMessage message={conversationNameError} />
          ) : null}
          <DialogFooter>
            <Button
              type='button'
              variant='outline'
              disabled={savingConversationName}
              onClick={() => setRenamingConversation(false)}
            >
              Cancel
            </Button>
            <Button
              type='submit'
              disabled={savingConversationName || !conversationName.trim()}
            >
              {savingConversationName ? 'Saving…' : 'Save'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
