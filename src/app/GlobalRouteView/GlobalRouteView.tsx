import type { GlobalRoute } from '../routing/useHashRoute/useHashRoute'
import { SectionErrorBoundary } from '../../components/ui/SectionErrorBoundary/SectionErrorBoundary'
import { lazy } from 'react'
import { GlobalShell } from '../shells/GlobalShell/GlobalShell'
import { useHashRoute } from '../routing/useHashRoute/useHashRoute'
import { emailPageHash } from '../../pages/EmailPage/emailPageHash/emailPageHash'
import {
  closeAgentConversation,
  readAgentConversationParam,
  writeAgentConversationParam,
} from '../../utils/navigation/agentFeatureUrl/agentFeatureUrl'
const ProjectsPage = lazy(() =>
  import('../../pages/ProjectsPage/ProjectsPage').then((module) => ({
    default: module.ProjectsPage,
  })),
)
const PersonalAssistantPage = lazy(() =>
  import('../../pages/PersonalAssistantPage/PersonalAssistantPage').then((module) => ({
    default: module.PersonalAssistantPage,
  })),
)
const EmailPage = lazy(() =>
  import('../../pages/EmailPage/EmailPage').then((module) => ({
    default: module.EmailPage,
  })),
)
const GlobalBrowserPage = lazy(() =>
  import('../../pages/GlobalBrowserPage/GlobalBrowserPage').then((module) => ({
    default: module.GlobalBrowserPage,
  })),
)
const AppSettingsPage = lazy(() =>
  import('../../pages/AppSettingsPage/AppSettingsPage').then((module) => ({
    default: module.AppSettingsPage,
  })),
)

export function GlobalRouteView({
  route,
  navigate,
  children,
}: {
  route: GlobalRoute
  navigate: ReturnType<typeof useHashRoute>['navigate']
  children: React.ReactNode
}) {
  const globalPage = route.name === 'app-settings' ? ('settings' as const) : route.name
  const settingsConversationId =
    route.name === 'app-settings'
      ? (readAgentConversationParam() ?? undefined)
      : undefined
  return (
    <GlobalShell
      page={globalPage}
      hideBars={route.name === 'email' && Boolean(route.threadId)}
      conversationId={
        route.name === 'personal-assistant' || route.name === 'email'
          ? route.conversationId
          : settingsConversationId
      }
      onSelectConversation={
        route.name === 'personal-assistant'
          ? (conversationId) =>
              navigate({
                to: `#/personal-assistant?conversation=${encodeURIComponent(conversationId)}`,
              })
          : route.name === 'email'
            ? (conversationId) =>
                navigate({
                  to: emailPageHash({
                    ...(route.accountId ? { accountId: route.accountId } : {}),
                    ...(route.threadId ? { threadId: route.threadId } : {}),
                    conversationId,
                  }),
                })
            : route.name === 'app-settings'
              ? (conversationId) => writeAgentConversationParam({ conversationId })
              : undefined
      }
      onClearConversation={
        route.name === 'personal-assistant' && route.conversationId
          ? () => navigate({ to: '#/personal-assistant' })
          : route.name === 'email' && route.conversationId
            ? () =>
                navigate({
                  to: emailPageHash({
                    ...(route.accountId ? { accountId: route.accountId } : {}),
                    ...(route.threadId ? { threadId: route.threadId } : {}),
                  }),
                })
            : route.name === 'app-settings' && settingsConversationId
              ? () => closeAgentConversation()
              : undefined
      }
    >
      <SectionErrorBoundary
        label={
          globalPage === 'personal-assistant'
            ? 'Personal Assistant'
            : globalPage.charAt(0).toUpperCase() + globalPage.slice(1)
        }
        resetKey={route}
      >
        {route.name === 'projects' ? (
          <ProjectsPage onCurrentProject={() => navigate({ to: '#/' })} />
        ) : route.name === 'email' ? (
          <EmailPage
            accountId={route.accountId}
            threadId={route.threadId}
            onNavigate={(to) => navigate({ to })}
          />
        ) : route.name === 'browser' ? (
          <GlobalBrowserPage />
        ) : route.name === 'personal-assistant' ? (
          <PersonalAssistantPage
            tab={route.tab}
            conversationId={route.conversationId}
            onNavigate={(to) => navigate({ to })}
          />
        ) : route.name === 'app-settings' ? (
          <AppSettingsPage
            tab={route.tab}
            {...(route.tab === 'debug' ? { section: route.section } : {})}
            {...(route.tab === 'content-studio'
              ? { contentStudioSection: route.section }
              : {})}
            {...(route.tab === 'agent-types' && route.typeId
              ? { typeId: route.typeId }
              : {})}
          />
        ) : null}
      </SectionErrorBoundary>
      {children}
    </GlobalShell>
  )
}
