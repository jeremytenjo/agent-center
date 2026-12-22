import { useState } from 'react'
import useSWR from 'swr'

import {
  ProviderSetupSteps,
  providerLabel,
} from '@agent-center/modules/projectSetup/ui/ProjectSetup/ProviderSetupSteps/ProviderSetupSteps'
import { ProviderScopeProvider } from '@agent-center/modules/providers/lib/useProviderScope/useProviderScope'
import { Alert, AlertDescription, AlertTitle } from '../../../components/ui/alert'
import { Button } from '../../../components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../../components/ui/card'
import { readSetupProvider } from '@agent-center/modules/projectSetup/lib/projectSetup/projectSetup'
import type { AgentModelSettingsView } from '../../../schemas/agentModel.schema'
import { apiGet } from '@agent-center/utils/api/api/api'
import { desktopBridge } from '@agent-center/utils/host/host/host'

const laterKey = 'ac:provider-onboarding-later'

const readLater = (): boolean => {
  try {
    return window.localStorage.getItem(laterKey) === '1'
  } catch {
    return false
  }
}

/**
 * The one thing Agent Center needs before agents can answer, asked once on the
 * Projects page instead of in every project: an AI provider on the Agent
 * Center accounts. Every project uses those unless it picks its own in its
 * General settings, so project setup no longer asks for a provider at all.
 * Only the desktop app has Agent Center accounts.
 */
export function ProviderOnboarding() {
  const desktop = Boolean(desktopBridge())
  // The Projects screen's server answers provider requests for the Agent Center accounts.
  const { data, mutate } = useSWR<AgentModelSettingsView>(
    desktop ? '/api/agent-models' : null,
    (path: string) => apiGet<AgentModelSettingsView>({ path }),
    { shouldRetryOnError: false },
  )
  const [later, setLater] = useState(readLater)
  const [connected, setConnected] = useState<string | null>(null)
  if (!desktop || !data) return null

  if (connected)
    return (
      <Alert role='status'>
        <AlertTitle>{connected} is connected</AlertTitle>
        <AlertDescription className='flex flex-col items-start gap-2'>
          <p className='text-pretty'>
            Every project can use it. To give one project its own provider, change it in
            that project’s General settings.
          </p>
          <Button size='sm' variant='ghost' onClick={() => setConnected(null)}>
            Dismiss
          </Button>
        </AlertDescription>
      </Alert>
    )
  if (later || readSetupProvider(data).ready) return null

  return (
    <Card>
      <CardHeader>
        <CardTitle>Connect an AI provider</CardTitle>
        <CardDescription className='text-pretty'>
          Agents need an AI provider to work. That’s the only thing Agent Center requires.
          Connect once and every project can use it.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ProviderScopeProvider value='global'>
          <ProviderSetupSteps
            onChanged={() => void mutate()}
            onConnected={(provider) => {
              setConnected(providerLabel(provider))
              void mutate()
            }}
            actions={
              <Button
                type='button'
                size='sm'
                variant='ghost'
                onClick={() => {
                  try {
                    window.localStorage.setItem(laterKey, '1')
                  } catch {
                    /* Without storage it asks again next time. */
                  }
                  setLater(true)
                }}
              >
                Set up later
              </Button>
            }
          />
        </ProviderScopeProvider>
      </CardContent>
    </Card>
  )
}
