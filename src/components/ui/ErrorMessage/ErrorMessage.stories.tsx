import type { Meta, StoryObj } from '@storybook/react-vite'
import { ClockIcon, XIcon } from 'lucide-react'

import { Alert, AlertDescription, AlertTitle } from '../alert'
import { Button } from '../button'
import { ErrorMessage } from './ErrorMessage'

const meta = {
  title: 'UI/ErrorMessage',
  component: ErrorMessage,
  parameters: {
    layout: 'fullscreen',
  },
  argTypes: {
    size: {
      control: 'inline-radio',
      options: ['sm', 'default'],
    },
  },
} satisfies Meta<typeof ErrorMessage>

export default meta
type Story = StoryObj<typeof meta>

export const ChatError: Story = {
  args: {
    size: 'sm',
    message:
      'Checking formatting...\nsrc/modules/content/ui/SocialAccounts/SocialAccountsSettings.tsx (3ms)\ntests/browser/socialAccountsSettings.browser.test.tsx (0ms) Format issues found in above 2 files. Run without `--check` to fix. Finished in 7ms on 29 files using 10 threads. pre-commit: format the files above with npx oxfmt --write <files>.',
  },
}

export const WithTitle: Story = {
  args: {
    size: 'sm',
    title: 'Pre-commit check failed',
    message:
      'Format issues found in 2 files. Run `npx oxfmt --write <files>` before committing.',
  },
}

export const DefaultSize: Story = {
  args: {
    size: 'default',
    title: 'Could not load project settings',
    message:
      'The local server closed the connection while reading agent-center.config.ts.',
  },
}

export const WithFixLinks: Story = {
  args: {
    size: 'sm',
    title: 'Provider sign-in required',
    message:
      'Your Codex session expired. Sign in again in General settings to continue running agents.',
    showFixLinks: true,
  },
}

export const WithActionsAndDismiss: Story = {
  args: {
    size: 'sm',
    title: 'Model unavailable',
    message: 'The selected model is not configured for this project.',
    actions: (
      <>
        <Button type='button' size='xs' variant='outline'>
          Open model settings
        </Button>
        <Button type='button' size='xs' variant='ghost'>
          Retry
        </Button>
      </>
    ),
    action: (
      <Button type='button' size='icon-xs' variant='ghost' aria-label='Dismiss error'>
        <XIcon />
      </Button>
    ),
  },
}

export const AlongsideWarningAlert: Story = {
  render: () => (
    <div className='flex flex-col gap-3'>
      <Alert variant='warning' role='status' className='shrink-0 text-xs'>
        <ClockIcon />
        <AlertTitle className='text-xs'>1 message waiting to send</AlertTitle>
        <AlertDescription className='text-xs'>
          Another agent conversation is using the shared project checkout. They send in
          order when it finishes.
        </AlertDescription>
      </Alert>

      <ErrorMessage
        size='sm'
        title='Could not send message'
        message='Checking formatting... pre-commit: format the files above with npx oxfmt --write <files>.'
      />

      <ErrorMessage
        size='sm'
        message='Checking formatting... src/modules/content/ui/SocialAccounts/SocialAccountsSettings.tsx (3ms) Format issues found in above 2 files.'
      />
    </div>
  ),
}
