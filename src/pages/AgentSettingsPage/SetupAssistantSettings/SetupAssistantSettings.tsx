import { useState } from 'react'
import {
  Card,
  CardAction,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../../components/ui/card'
import { Switch } from '../../../components/ui/switch'
import { useSetupAssistantVisibility } from '../../../hooks/useSetupAssistantVisibility/useSetupAssistantVisibility'

export function SetupAssistantSettings() {
  const visibility = useSetupAssistantVisibility()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  return (
    <Card>
      <CardHeader>
        <CardTitle id='setup-assistant-setting'>Setup assistant</CardTitle>
        <CardDescription id='setup-assistant-setting-description'>
          Open the Project setup conversation automatically while the project needs setup
          or an AI provider. The assistant stays available in the agents list.
        </CardDescription>
        <CardAction>
          <Switch
            aria-labelledby='setup-assistant-setting'
            aria-describedby='setup-assistant-setting-description'
            checked={visibility.visible}
            disabled={visibility.loading || saving || Boolean(visibility.error)}
            onCheckedChange={(checked) => {
              setSaving(true)
              setError('')
              void visibility
                .setVisible(checked)
                .catch((failure: unknown) =>
                  setError(failure instanceof Error ? failure.message : String(failure)),
                )
                .finally(() => setSaving(false))
            }}
          />
        </CardAction>
        {error || visibility.error ? (
          <p role='alert' className='text-sm text-destructive'>
            {error || visibility.error}
          </p>
        ) : null}
      </CardHeader>
    </Card>
  )
}
