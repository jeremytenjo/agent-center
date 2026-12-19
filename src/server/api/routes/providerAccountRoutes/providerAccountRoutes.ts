import { restartRuntimeSupervisor } from '../../../agents/runtimeRecovery/supervisor'
import { z } from 'zod'
import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import {
  listAgentModelSettings,
  listProjectDefaultOverrides,
  resetProjectDefaults,
  changeProviderSource,
  readAgentModelSettings,
  setCodexAccountId,
} from '../../../../core/agents/agentModelSettings/agentModelSettings'
import {
  globalProviderRoot,
  hasOwnProviderSettings,
  providerSourceSchema,
  readProviderSource,
} from '../../../../core/agents/providerSource/providerSource'
import {
  createCodexAccount,
  listCodexAccounts,
  readCodexAccountStatus,
  startCodexLogin,
} from '../../../../core/agents/codexAccounts/codexAccounts'
import {
  readClaudeAuthStatus,
  resolveClaudeConfigDir,
  startClaudeLogin,
} from '../../../../core/agents/claudeAccounts/claudeAccounts'
import { readBody, sendJson } from '../../http/http'
import type { Route } from '../../routeContext/routeContext'

/** Maps items with at most `limit` calls in flight, keeping their order. */
async function mapLimited<T, R>(props: {
  items: T[]
  limit: number
  map: (item: T) => Promise<R>
}): Promise<R[]> {
  const results: R[] = Array.from({ length: props.items.length })
  let next = 0
  const worker = async (): Promise<void> => {
    while (next < props.items.length) {
      const index = next++
      results[index] = await props.map(props.items[index]!)
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(props.limit, props.items.length) }, worker),
  )
  return results
}

export const providerAccountRoutes: Route[] = [
  {
    method: 'GET',
    path: '/api/provider-source',
    handle: async ({ response, globalScope, modelRoot, accountRoot }) => {
      const global = globalProviderRoot().root
      sendJson({
        response,
        status: 200,
        body: {
          scope: globalScope ? 'global' : 'project',
          globalAvailable: Boolean(global),
          ...readProviderSource({ root: modelRoot }),
          ownSettingsSaved:
            !globalScope && hasOwnProviderSettings({ root: modelRoot }).saved,
          overriddenDefaults: globalScope
            ? []
            : (await listProjectDefaultOverrides({ root: modelRoot })).overrides,
          providerRoot: accountRoot(),
          usesGlobal: Boolean(global) && accountRoot() === global,
          connectedProviders: (await listAgentModelSettings({ root: modelRoot }))
            .configuredProviders.length,
        },
      })
    },
  },
  {
    method: 'POST',
    path: '/api/provider-source',
    handle: async ({ request, response, globalScope, modelRoot }) => {
      const parsed = providerSourceSchema.safeParse(await readBody({ request }))
      if (!parsed.success || globalScope)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Choose where this project gets its provider accounts.',
        })
      try {
        sendJson({
          response,
          status: 200,
          body: await changeProviderSource({ root: modelRoot, source: parsed.data }),
        })
      } catch (error) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message:
            error instanceof Error
              ? error.message
              : 'Could not change the provider accounts.',
        })
      }
    },
  },
  {
    method: 'POST',
    path: '/api/provider-source/reset-defaults',
    handle: async ({ response, globalScope, modelRoot }) => {
      if (globalScope)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Agent Center defaults have nothing to reset to.',
        })
      sendJson({
        response,
        status: 200,
        body: await resetProjectDefaults({ root: modelRoot }),
      })
    },
  },
  {
    method: 'POST',
    path: '/api/agent-runtime/restart',
    handle: async ({ response, options }) => {
      await restartRuntimeSupervisor({ root: options.root })
      sendJson({ response, status: 200, body: { restarted: true } })
    },
  },
  {
    method: 'GET',
    path: '/api/claude-account',
    handle: async ({ response, url, modelRoot, accountRoot }) => {
      const { settings } = await readAgentModelSettings({ root: modelRoot })
      const accounts = await Promise.all(
        (['machine', 'project'] as const).map(async (account) => {
          const status = await readClaudeAuthStatus({
            configDir: await resolveClaudeConfigDir({ root: accountRoot(), account }),
            fresh: url.searchParams.get('refresh') === '1',
          })
          return { account, signedIn: status.signedIn, email: status.email }
        }),
      )
      sendJson({
        response,
        status: 200,
        body: { selected: settings.claudeAccount ?? 'machine', accounts },
      })
    },
  },
  {
    method: 'POST',
    path: '/api/claude-account/login',
    handle: async ({ request, response, accountRoot }) => {
      const parsed = z
        .object({ account: z.enum(['machine', 'project']) })
        .strict()
        .safeParse(await readBody({ request }))
      if (!parsed.success)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Choose which Claude account to sign in.',
        })
      try {
        await startClaudeLogin({
          configDir: await resolveClaudeConfigDir({
            root: accountRoot(),
            account: parsed.data.account,
          }),
        })
      } catch (error) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message:
            error instanceof Error
              ? `Could not start Claude sign-in: ${error.message}`
              : 'Could not start Claude sign-in.',
        })
      }
      sendJson({ response, status: 200, body: { started: true } })
    },
  },
  {
    method: 'GET',
    path: '/api/codex-accounts',
    handle: async ({ response, modelRoot, accountRoot }) => {
      const { settings } = await readAgentModelSettings({ root: modelRoot })
      const { accounts } = await listCodexAccounts({ root: accountRoot() })
      const projectAccount = accounts.find((account) => account.owned)
      // Each status starts the Codex CLI; starting many at once stalls the server.
      const statuses = await mapLimited({
        items: accounts,
        limit: 6,
        map: async (account) => ({
          id: account.id,
          ...(await readCodexAccountStatus({ home: account.home })),
        }),
      })
      sendJson({
        response,
        status: 200,
        body: {
          accounts,
          selectedId:
            settings.codexAccountId &&
            accounts.some((account) => account.id === settings.codexAccountId)
              ? settings.codexAccountId
              : (projectAccount ?? accounts[0]!).id,
          statuses,
        },
      })
    },
  },
  {
    method: 'POST',
    path: '/api/codex-accounts',
    handle: async ({ request, response, accountRoot }) => {
      const parsed = z
        .object({ name: z.string().trim().min(1).max(40) })
        .strict()
        .safeParse(await readBody({ request }))
      if (!parsed.success)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Name the account with 1–40 characters.',
        })
      sendJson({
        response,
        status: 201,
        body: await createCodexAccount({
          root: accountRoot(),
          name: parsed.data.name,
        }),
      })
    },
  },
  {
    method: 'POST',
    path: '/api/codex-accounts/login',
    handle: async ({ request, response, accountRoot }) => {
      const parsed = z
        .object({ accountId: z.string().trim().min(1).max(64) })
        .strict()
        .safeParse(await readBody({ request }))
      if (!parsed.success)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Choose an existing Codex account.',
        })
      const { accounts } = await listCodexAccounts({ root: accountRoot() })
      const account = accounts.find((item) => item.id === parsed.data.accountId)
      if (!account)
        throw new AgentCenterError({
          code: ERROR_CODES.selectionNotFound,
          message: 'That Codex account no longer exists.',
        })
      try {
        await startCodexLogin({ home: account.home })
      } catch (error) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message:
            error instanceof Error
              ? `Could not start Codex sign-in: ${error.message}`
              : 'Could not start Codex sign-in.',
        })
      }
      sendJson({ response, status: 200, body: { started: true } })
    },
  },
  {
    method: 'POST',
    path: '/api/codex-accounts/select',
    handle: async ({ request, response, modelRoot }) => {
      const parsed = z
        .object({ accountId: z.string().trim().min(1).max(64).nullable() })
        .strict()
        .safeParse(await readBody({ request }))
      if (!parsed.success)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Choose an existing Codex account.',
        })
      sendJson({
        response,
        status: 200,
        body: {
          settings: await setCodexAccountId({
            root: modelRoot,
            accountId: parsed.data.accountId,
          }),
        },
      })
    },
  },
]
