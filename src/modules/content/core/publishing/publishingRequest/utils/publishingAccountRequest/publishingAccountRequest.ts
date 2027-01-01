import { randomBytes } from 'node:crypto'
import {
  PORTFOLIO_DESTINATION,
  readPortfolioSite,
} from '../../../portfolioSite/portfolioSite'
import {
  deletePublishingCredential,
  writePublishingCredential,
} from '../../../publishingCredentials/publishingCredentials'
import { contentError } from '../../../../content/contentRepository/utils/contentFiles'
import { defaultPublishingRegistry } from '../../../defaultPublishingRegistry/defaultPublishingRegistry'
import type { PublishingScope, RequestFor } from '../publishingScope/publishingScope'
import type { PublishingRequest } from '../../../../../../../schemas/publishing.schema'

/** Connects, checks or disconnects a publishing account or portfolio site. */
export async function publishingAccountRequest(
  scope: PublishingScope<
    Exclude<
      PublishingRequest,
      | { selection: unknown }
      | { jobId: string }
      | { selections: unknown }
      | RequestFor<
          | 'set-auto-schedule'
          | 'set-publisher'
          | 'catalog'
          | 'plan'
          | 'discard-plan'
          | 'cancel-portfolio'
        >
    >
  >,
) {
  const { request, project, accounts, adapterFor } = scope
  const props = { describe: scope.describe }
  if (request.operation === 'connect') {
    const adapter = adapterFor(request.destination)
    if (props.describe)
      return {
        confirmation: {
          title: 'Connect publishing account?',
          detail: [
            adapter.label,
            request.target,
            request.ownership === 'personal'
              ? 'Global: each project chooses whether to use it'
              : 'Restricted to this project',
            'Keychain item ' + request.credential,
          ]
            .filter(Boolean)
            .join('\n'),
        },
      }
    return accounts.connect({
      adapter,
      project,
      reference: request.credential,
      target: request.target,
      ownership: request.ownership,
    })
  }
  if (request.operation === 'connect-key') {
    const adapter = adapterFor(request.destination)
    if (props.describe)
      return {
        confirmation: {
          title: 'Connect ' + adapter.label + '?',
          detail: [
            adapter.label,
            request.target,
            request.ownership === 'personal'
              ? 'Global: each project chooses whether to use it'
              : 'Restricted to this project',
            'The key is saved in macOS Keychain.',
          ]
            .filter(Boolean)
            .join('\n'),
        },
      }
    const reference = 'key-' + randomBytes(16).toString('hex')
    await writePublishingCredential({
      destination: adapter.id,
      reference,
      credential: { accessToken: request.secret },
    })
    return accounts
      .connect({
        adapter,
        project,
        reference,
        target: request.target,
        ownership: request.ownership,
      })
      .catch(async (error: unknown) => {
        await deletePublishingCredential({ destination: adapter.id, reference })
        throw error
      })
  }
  if (request.operation === 'connect-browser') {
    const label =
      defaultPublishingRegistry.get(request.destination)?.label ?? request.destination
    const handle = '@' + request.username.trim().replace(/^@+/, '')
    if (props.describe)
      return {
        confirmation: {
          title: 'Add social account for computer use?',
          detail: [
            label,
            handle,
            request.profileUrl,
            request.ownership === 'personal'
              ? 'Global: each project chooses whether to use it'
              : 'Restricted to this project',
          ]
            .filter(Boolean)
            .join('\n'),
        },
      }
    return accounts.connectBrowser({
      destination: request.destination,
      username: request.username,
      displayName: request.displayName,
      profileUrl: request.profileUrl,
      channels: request.channels,
      ownership: request.ownership,
    })
  }
  if (request.operation === 'update-account-channels') {
    return accounts.updateChannels({
      id: request.accountId,
      channels: request.channels,
    })
  }
  if (request.operation === 'connect-portfolio') {
    const { site } = await readPortfolioSite({ path: request.path })
    if (props.describe)
      return {
        confirmation: {
          title: 'Link portfolio website?',
          detail: [
            site.siteUrl,
            site.path,
            'Content Agents will write published posts into this repository.',
            request.ownership === 'personal'
              ? 'Global: each project chooses whether to use it'
              : 'Used by this project instead of your global portfolio',
          ].join('\n'),
        },
      }
    return accounts.connectPortfolio({ site, ownership: request.ownership })
  }
  if ('accountId' in request) return existingAccountRequest({ ...scope, request })
  return contentError({ message: 'Unknown publishing request.' })
}

/** Disconnects or checks an account, or selects it for or removes it from this project. */
async function existingAccountRequest(
  scope: PublishingScope<
    RequestFor<
      'disconnect' | 'check-account' | 'select-for-project' | 'remove-from-project'
    >
  >,
) {
  const { request, project, accounts, adapterFor } = scope
  const { account } = accounts.find({
    id: request.accountId,
    active: true,
    // Account management also reaches global accounts this project did not select.
    anyPersonal: true,
  })
  const name =
    account.displayName +
    ' · ' +
    (defaultPublishingRegistry.get(account.destination)?.label ?? account.destination)
  if (scope.describe)
    return {
      confirmation:
        request.operation === 'select-for-project'
          ? {
              title:
                account.destination === PORTFOLIO_DESTINATION
                  ? 'Use the global portfolio in this project?'
                  : 'Use this account in this project?',
              detail: name,
            }
          : request.operation === 'remove-from-project'
            ? {
                title: 'Remove account from this project?',
                detail: [
                  name,
                  account.projectId
                    ? 'This account belongs to this project and will be disconnected.'
                    : 'It stays available in your other projects and in Agent Center settings.',
                ].join('\n'),
              }
            : {
                title:
                  request.operation === 'disconnect'
                    ? 'Disconnect publishing account?'
                    : 'Check publishing account?',
                detail: name,
              },
    }
  if (request.operation === 'disconnect') return accounts.disconnect({ id: account.id })
  if (request.operation === 'remove-from-project')
    return accounts.removeFromProject({ id: account.id })
  if (request.operation === 'select-for-project')
    return accounts.selectForProject({ id: account.id })
  return {
    account: (
      await accounts.credentials({
        id: account.id,
        adapter: adapterFor(account.destination),
        project,
        anyPersonal: true,
      })
    ).account,
  }
}
