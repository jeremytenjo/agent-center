import { useState } from 'react'
import { SparklesIcon } from 'lucide-react'

import { Button } from '../../../../../components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../../../../components/ui/card'
import { Field, FieldDescription, FieldLabel } from '../../../../../components/ui/field'
import { Input } from '../../../../../components/ui/input'

export function PosthogConnect(props: {
  host?: string
  projectId?: string
  hasKey: boolean
  onSave: (input: { host: string; projectId: string; key: string }) => Promise<void>
  onSetupWithAgent: () => Promise<void>
  onCancel?: () => void
}) {
  const [host, setHost] = useState(props.host ?? 'https://us.posthog.com')
  const [projectId, setProjectId] = useState(props.projectId ?? '')
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [startingAgent, setStartingAgent] = useState(false)
  return (
    <Card>
      <CardHeader>
        <CardTitle>Connect PostHog</CardTitle>
        <CardDescription className='text-pretty'>
          The host and project id are saved in hq/hq.json. The personal API key stays in
          this Mac&apos;s Keychain and never leaves Agent Center&apos;s server.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className='flex flex-col gap-3'
          onSubmit={(event) => {
            event.preventDefault()
            setBusy(true)
            void props
              .onSave({ host: host.trim(), projectId: projectId.trim(), key: key.trim() })
              .finally(() => {
                setBusy(false)
                setKey('')
              })
          }}
        >
          <div className='grid gap-3 sm:grid-cols-2'>
            <Field>
              <FieldLabel htmlFor='hq-posthog-host'>Host</FieldLabel>
              <Input
                id='hq-posthog-host'
                value={host}
                onChange={(event) => setHost(event.target.value)}
              />
              <FieldDescription>
                https://us.posthog.com or https://eu.posthog.com
              </FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor='hq-posthog-project'>Project id</FieldLabel>
              <Input
                id='hq-posthog-project'
                inputMode='numeric'
                value={projectId}
                onChange={(event) => setProjectId(event.target.value)}
              />
              <FieldDescription>The number in your PostHog project URL.</FieldDescription>
            </Field>
          </div>
          <Field>
            <FieldLabel htmlFor='hq-posthog-key'>Personal API key</FieldLabel>
            <Input
              id='hq-posthog-key'
              type='password'
              autoComplete='off'
              placeholder={
                props.hasKey ? 'Saved. Paste a new key to replace it.' : 'phx_…'
              }
              value={key}
              onChange={(event) => setKey(event.target.value)}
            />
            <FieldDescription>
              Create one in PostHog under Settings → Personal API keys with query read
              access.
            </FieldDescription>
          </Field>
          <div className='flex flex-wrap gap-2'>
            <Button
              type='submit'
              disabled={
                busy ||
                startingAgent ||
                !projectId.trim() ||
                (!props.hasKey && !key.trim())
              }
            >
              Save connection
            </Button>
            <Button
              type='button'
              variant='outline'
              disabled={busy || startingAgent}
              onClick={() => {
                setStartingAgent(true)
                void props.onSetupWithAgent().finally(() => setStartingAgent(false))
              }}
            >
              <SparklesIcon data-icon='inline-start' />
              Setup with Agent
            </Button>
            {props.onCancel && (
              <Button type='button' variant='ghost' onClick={props.onCancel}>
                Cancel
              </Button>
            )}
          </div>
        </form>
      </CardContent>
    </Card>
  )
}
