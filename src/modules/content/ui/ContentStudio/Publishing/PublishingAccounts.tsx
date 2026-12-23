import { useState } from 'react'
import useSWR from 'swr'
import { ChevronRightIcon } from 'lucide-react'
import { Badge } from '../../../../../components/ui/badge'
import { Button } from '../../../../../components/ui/button'
import { Checkbox } from '../../../../../components/ui/checkbox'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../../../../components/ui/card'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '../../../../../components/ui/collapsible'
import { FieldGroup } from '../../../../../components/ui/field'
import type { PublishingRequest } from '../../../../../schemas/publishing.schema'
import { PortfolioSettings } from '../../SocialAccounts/PortfolioSettings'
import { SocialAccountsSettings } from '../../SocialAccounts/SocialAccountsSettings'
import { StudioError, StudioSelect, StudioText } from '../StudioControls'
import { confirmPublishing, publishingApi, type PublishingCatalog } from './publishingApi'
import { desktopBridge } from '../../../../../utils/host/host/host'

/** Connect, check and disconnect the publishing accounts this project can use. */
export function PublishingAccounts(props: { active: boolean; projectId?: string }) {
  const [accountAdapter, setAccountAdapter] = useState('x')
  const [reference, setReference] = useState('')
  const [target, setTarget] = useState('')
  const [clientId, setClientId] = useState('')
  const [mediaScope, setMediaScope] = useState(false)
  const [ownership, setOwnership] = useState<'personal' | 'project'>('personal')
  const [working, setWorking] = useState(false)
  const [failure, setFailure] = useState<unknown>()
  const [feedback, setFeedback] = useState('')
  const projectId = props.projectId
  const catalog = useSWR<PublishingCatalog>(
    props.active && projectId ? ['publishing-accounts', projectId] : null,
    () => publishingApi({ body: { operation: 'catalog', projectId } }),
  )
  const native = Boolean(desktopBridge()?.confirmPublishing)
  const label = (id: string) =>
    catalog.data?.destinations.find((item) => item.id === id)?.label ?? id
  const accountDestination = catalog.data?.destinations.find(
    (item) => item.id === accountAdapter,
  )
  const accounts = (catalog.data?.accounts ?? []).filter(
    (item) =>
      item.mode !== 'browser' &&
      item.mode !== 'local' &&
      (!item.projectId || item.projectId === projectId),
  )

  async function action(request: PublishingRequest) {
    setWorking(true)
    setFailure(undefined)
    setFeedback('')
    try {
      const { result } = await confirmPublishing({ request })
      if (!result.cancelled) setFeedback('Publishing action confirmed.')
      await catalog.mutate()
    } catch (error) {
      setFailure(error)
    } finally {
      setWorking(false)
    }
  }

  async function connectOAuth() {
    const connect = desktopBridge()?.connectPublishingOAuth
    if (!connect) return
    setWorking(true)
    setFailure(undefined)
    setFeedback('')
    try {
      const result = (await connect({
        clientId: clientId.trim(),
        projectId,
        destination: accountAdapter,
        ownership,
        media: mediaScope,
      })) as { cancelled?: boolean }
      if (!result.cancelled) setFeedback('Publishing account connected.')
      await catalog.mutate()
    } catch (error) {
      setFailure(error)
    } finally {
      setWorking(false)
    }
  }

  return (
    <div className='flex flex-col gap-6'>
      <PortfolioSettings />
      <SocialAccountsSettings />
      <Collapsible>
        <CollapsibleTrigger asChild>
          <Button
            type='button'
            variant='ghost'
            size='sm'
            className='group text-muted-foreground hover:text-foreground'
          >
            <ChevronRightIcon
              aria-hidden='true'
              className='size-3.5 transition-transform group-data-[state=open]:rotate-90'
            />
            Advanced: API &amp; website publishing (Keychain / OAuth)
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent className='pt-3'>
          <Card size='sm'>
            <CardHeader>
              <CardTitle>API &amp; website publishing</CardTitle>
              <CardDescription className='text-pretty'>
                Optional direct API or MDX website publishing. Save your provider
                credential in macOS Keychain under service “Agent Center Publishing”
                followed by the destination ID, or connect via OAuth below.
              </CardDescription>
            </CardHeader>
            <CardContent className='flex flex-col gap-3'>
              {accounts.map((item) => (
                <div key={item.id} className='flex flex-wrap items-center gap-2 text-sm'>
                  <span>
                    {item.displayName}
                    {item.username ? ' · @' + item.username : ''}
                  </span>
                  <Badge variant='outline'>{label(item.destination)}</Badge>
                  <Badge variant='secondary'>
                    {item.projectId ? 'This project' : 'Personal'}
                  </Badge>
                  <span className='text-xs text-muted-foreground'>
                    {item.connected
                      ? item.expiresAt && item.expiresAt <= Date.now()
                        ? 'Credential expired'
                        : 'Connected'
                      : 'Disconnected'}
                    {' · Checked '}
                    {new Date(item.checkedAt).toLocaleDateString()}
                    {!!item.permissions.length && ' · ' + item.permissions.join(', ')}
                  </span>
                  {item.connected && (
                    <>
                      <Button
                        size='sm'
                        variant='ghost'
                        disabled={working || !native}
                        onClick={() =>
                          void action({
                            operation: 'check-account',
                            projectId: item.projectId ?? projectId,
                            accountId: item.id,
                          })
                        }
                      >
                        Check account
                      </Button>
                      <Button
                        size='sm'
                        variant='ghost'
                        disabled={working || !native}
                        onClick={() =>
                          void action({
                            operation: 'disconnect',
                            projectId: item.projectId ?? projectId,
                            accountId: item.id,
                          })
                        }
                      >
                        Disconnect
                      </Button>
                    </>
                  )}
                </div>
              ))}
              {catalog.data && !accounts.length && (
                <p className='text-sm text-muted-foreground'>
                  No publishing accounts yet.
                </p>
              )}
              <FieldGroup className='grid gap-2 sm:grid-cols-2'>
                <StudioSelect
                  label='API destination'
                  value={accountAdapter}
                  onChange={(value) => {
                    setAccountAdapter(value)
                    setTarget('')
                  }}
                  options={
                    catalog.data?.destinations
                      .filter((item) => item.api)
                      .map((item) => ({ value: item.id, label: item.label })) ?? []
                  }
                />
                <StudioText
                  label={'Keychain account name · ' + accountAdapter}
                  value={reference}
                  onChange={setReference}
                />
                {(!accountDestination?.accountTarget ||
                  accountDestination.accountTargetScope === 'any') && (
                  <StudioSelect
                    label='Ownership'
                    value={ownership}
                    options={[
                      { value: 'personal', label: 'Personal' },
                      { value: 'project', label: 'This project only' },
                    ]}
                    onChange={(value) =>
                      setOwnership(value === 'project' ? 'project' : 'personal')
                    }
                  />
                )}
                {accountDestination?.accountTarget && (
                  <StudioText
                    label={accountDestination.accountTarget}
                    value={target}
                    onChange={setTarget}
                  />
                )}
              </FieldGroup>
              <StudioError error={catalog.error ?? failure} />
              {feedback && (
                <p role='status' className='text-xs text-muted-foreground'>
                  {feedback}
                </p>
              )}
              <Button
                size='sm'
                className='self-start'
                disabled={
                  !native ||
                  !projectId ||
                  working ||
                  !reference.trim() ||
                  Boolean(accountDestination?.accountTarget && !target.trim())
                }
                onClick={() =>
                  void action({
                    operation: 'connect',
                    projectId,
                    destination: accountAdapter,
                    credential: reference.trim(),
                    target: target.trim() || undefined,
                    ownership:
                      accountDestination?.accountTarget &&
                      accountDestination.accountTargetScope !== 'any'
                        ? 'project'
                        : ownership,
                  })
                }
              >
                Connect account
              </Button>
              {accountDestination?.oauth && desktopBridge()?.isMac && (
                <FieldGroup className='gap-2 border-t pt-3'>
                  <StudioText
                    label='OAuth public client ID'
                    value={clientId}
                    onChange={setClientId}
                    disabled={working}
                  />
                  <p className='text-xs text-muted-foreground'>
                    Developer app callback http://127.0.0.1:39178/agent-center-publishing
                  </p>
                  <label className='flex items-center gap-2 text-sm'>
                    <Checkbox
                      checked={mediaScope}
                      disabled={working}
                      onCheckedChange={(checked) => setMediaScope(checked === true)}
                    />
                    Allow media uploads
                  </label>
                  <Button
                    size='sm'
                    variant='outline'
                    className='self-start'
                    disabled={
                      working ||
                      !projectId ||
                      !clientId.trim() ||
                      !desktopBridge()?.connectPublishingOAuth
                    }
                    onClick={() => void connectOAuth()}
                  >
                    Connect in browser
                  </Button>
                </FieldGroup>
              )}
            </CardContent>
          </Card>
        </CollapsibleContent>
      </Collapsible>
    </div>
  )
}
