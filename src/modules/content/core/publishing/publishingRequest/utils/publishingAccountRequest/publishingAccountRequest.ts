import { randomBytes } from 'node:crypto'
import { readPortfolioSite } from '../../../portfolioSite/portfolioSite'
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
          'set-auto-schedule' | 'catalog' | 'plan' | 'discard-plan' | 'cancel-portfolio'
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
              ? 'Available across projects'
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
            request.ownership === 'personal'
              ? 'Available across projects'
              : 'Restricted to this project',
            'The key is saved in macOS Keychain.',
          ].join('\n'),
        },
      }
    const reference = 'key-' + randomBytes(16).toString('hex')
    await writePublishingCredential({
      destination: adapter.id,
      reference,
      credential: { accessToken: request.secret },
    })
    return accounts
      .connect({ adapter, project, reference, ownership: request.ownership })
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
              ? 'Available across projects'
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
      ownership: request.ownership,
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
          ].join('\n'),
        },
      }
    return accounts.connectPortfolio({ site })
  }
  if ('accountId' in request) {
    const { account } = accounts.find({ id: request.accountId, active: true })
    if (props.describe)
      return {
        confirmation: {
          title:
            request.operation === 'disconnect'
              ? 'Disconnect publishing account?'
              : 'Check publishing account?',
          detail:
            account.displayName +
            ' · ' +
            (defaultPublishingRegistry.get(account.destination)?.label ??
              account.destination),
        },
      }
    if (request.operation === 'disconnect') return accounts.disconnect({ id: account.id })
    return {
      account: (
        await accounts.credentials({
          id: account.id,
          adapter: adapterFor(account.destination),
          project,
        })
      ).account,
    }
  }
  return contentError({ message: 'Unknown publishing request.' })
}
