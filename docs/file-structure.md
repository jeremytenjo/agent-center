# File structure plan

The target layout for `src/`, and the phases that get there. **Status: phases 1 to 3 done; phase 4 in progress.** Until a phase is marked done, the current layout and the rules in `AGENTS.md` apply.

## Goals

- Code for one area (conversations, workspace, source control and so on) lives together in `src/modules/<area>/`.
- `src/utils/` holds only code shared across areas. It replaces `src/hooks/`, `src/lib/` and `src/utils/`.
- Planning UI (features, tasks, approvals) stays outside modules, as `AGENTS.md` requires for the planning core.
- Imports use the existing `@agent-center/*` alias (`src/*`), already set up in `tsconfig.json`, every Vite mode and Vitest. Code the Node side loads (core, server, CLI, MCP, module `core`/`server`/`cli`, the desktop host and anything they import) uses relative paths: the CLI and agents run `tsx` from other folders, where tsconfig paths do not resolve. `tests/architecture.test.ts` enforces it.

## Target layout

```
src/
├── app/
│   ├── App.tsx, main.tsx, styles.css
│   ├── routing/            useHashRoute
│   └── shells/             app frame and chrome (see Components)
├── pages/                  one thin folder per route
├── utils/                  shared across areas
│   ├── api/
│   ├── host/
│   ├── navigation/
│   ├── features/
│   ├── project/
│   └── lib/                general helpers and hooks
├── modules/<area>/
│   ├── core/               no React; shared with the server
│   ├── server/
│   ├── cli/
│   ├── lib/                the module's hooks and browser helpers (new layer)
│   └── ui/                 React components
├── components/
│   ├── ui/                 shadcn primitives, Ui.tsx and general components
│   ├── plan/               planning UI
│   └── markdown/
└── core/  server/  cli/  mcp/  schemas/     unchanged
```

Inside every group, each item keeps its own folder, for example `utils/lib/formatName/formatName.ts`. Hooks and plain helpers share a group when they share a topic.

## Module layers

| Layer     | Holds                                       | May import                                |
| --------- | ------------------------------------------- | ----------------------------------------- |
| `core/`   | Logic without React, shared with the server | other `core/` code                        |
| `server/` | API routes                                  | `core/`                                   |
| `cli/`    | Commands                                    | `core/`                                   |
| `lib/`    | Hooks and browser-side helpers for the UI   | `core/`; never `ui/`, `server/` or `cli/` |
| `ui/`     | React components                            | `lib/`, `core/`                           |

Import the file that defines what you need; layers have no barrel `index.ts` (the older modules' existing ones stay until they are removed, and an index never re-exports another). Helpers used by one component stay in that component's `utils/` folder (such as `email/ui/utils/`); only module-wide helpers go in `lib/`.

## Where `hooks/`, `lib/` and `utils/` go

`lib/utils.ts` is removed: it only re-exports `cn`, so its importers import from `'cn'` directly.

| Destination                  | Items                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `utils/api/`                 | api, apiCache, apiEvents, useApiResource, useRefetchOnApiEvents, describeLoadError, stableStringify                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `utils/host/`                | host, useComposerView, titleBarMenuActions, titleBarMenuBridge, nativeFileShare                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `utils/navigation/`          | useHashRoute (moves on to `app/routing/` in phase 4), agentFeatureUrl, mainAppUrl, keyboardShortcuts, useGlobalShortcuts, cyclePanelIndex, useDockTabCycle, useDockviewTabNavigation, useHiddenPanels, searchNavigation, commandBarRecents, openNotificationEvent, notificationTarget                                                                                                                                                                                                                               |
| `utils/features/`            | featureNaming, featureSort, newFeatureEvent, useFeatureTaskPlan, useReviewerIdentity                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `utils/project/`             | projectCreation, projectInitialization, projectMedia, projectStartup, projectStorage, uniqueMediaName, useProjectConfigFileChange                                                                                                                                                                                                                                                                                                                                                                                   |
| `utils/lib/`                 | dragDropSensors, markdownDocumentClass, formatName, searchText, useNow, usePullToRefresh, useStickToBottom                                                                                                                                                                                                                                                                                                                                                                                                          |
| `modules/conversations/lib/` | agentDrafts, agentName, agentRequests, chatAttachments, chatFileLinks, composerFocus, conversationInboxAction, conversationMessageItems, conversationTitle, featureChatAttachments, featureConversationItems, fileChanges, openConversation, parseConversationError, sidebarConversations, optimisticSettle, useActiveConversationId, useAgentRailOpen, useConversation, useConversationQueue, useDraftAttachments, useOptimisticMessages, useOptimisticSettle, usePendingConversation, usePendingPersonalAssistant |
| `modules/workspace/lib/`     | workspaceServers, workspaceScope, workspaceProjectFile, workspaceBrowser, terminalActivity, terminalFailureMessage, renderTerminalText, previewTerminalOutput, previewTerminalRun, savePreviewScript, npmScriptRuns                                                                                                                                                                                                                                                                                                 |
| `modules/sourceControl/lib/` | sourceControl, gitRemote, useSourceControlPanel, workspaceDiffRequest                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `modules/browser/lib/`       | browserFavorites, browserHistory, browserNewTab, browserProfiles, addressSuggestions, useBrowserAgentActive                                                                                                                                                                                                                                                                                                                                                                                                         |
| `modules/providers/lib/`     | agentModels, agentTypeStartModel, providerScope, useConnectedModelLabel, useProviderOwner, useProviderUsage                                                                                                                                                                                                                                                                                                                                                                                                         |
| `modules/projectSetup/lib/`  | projectSetup, useProjectSetup, useSetupConversationBootstrap, useSetupProvider (useSetupProviderCta renders UI, so it is in `ui/`)                                                                                                                                                                                                                                                                                                                                                                                  |
| `modules/hostUpdate/lib/`    | useHostView (titleBarUpdate is in `utils/host`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `modules/handoffs/lib/`      | handoffProvenance, handoffsPanel, useHandoffs, useHandoffOverviewPages                                                                                                                                                                                                                                                                                                                                                                                                                                              |

That is 44 items in `utils/` and 63 in module `lib/` folders: all 107 current items.

## Where `components/` goes

| Destination                 | Components                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `modules/conversations/ui/` | AgentComposer, AgentConversationPane, AgentInteractionCards, AgentPlanCard, AgentRailRevealHandle, AgentSidebarResizeHandle, AgentTypeEditor, AttachmentPreview, ChatAttachment, ComposerInput, ConversationFileChanges, ConversationMessage, ConversationRow, ConversationSearchInput, ConversationSection, ConversationThread, DeleteConversationDialog, NewAgentComposer, PersonalAssistantSidebar, QueuedAttachments, SettleConversationButton |
| `modules/workspace/ui/`     | DockableWorkspace, FileEdit, FilePreview, FileSearch, FilesPanel, PortConflictNotice, PreviewScriptPicker, PreviewWorkspace, ProcessLogsCard, WorkspaceNpmScripts, WorkspaceTerminal, WorkspacesSkeleton                                                                                                                                                                                                                                           |
| `modules/sourceControl/ui/` | DiffLines, PatchDiffView, SourceControl                                                                                                                                                                                                                                                                                                                                                                                                            |
| `modules/providers/ui/`     | AgentModelSelect, ClaudeAccount, CodexAccounts, ProviderLogo, ProviderUsageStatus (the ProviderScope context is `lib/useProviderScope`)                                                                                                                                                                                                                                                                                                            |
| `modules/projectSetup/ui/`  | ProjectInitProgress, ProjectSetup                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `modules/hostUpdate/ui/`    | BuildBadge, DatabaseUpdateNotice, HostUpdateButton, HostUpdateControls, HostUpdateLogSidebar, PromotionDialog                                                                                                                                                                                                                                                                                                                                      |
| `modules/handoffs/ui/`      | ClarificationDecisionCard, HandoffsPanel, InitiativeAuthorizationCard, InitiativeControls                                                                                                                                                                                                                                                                                                                                                          |
| `components/plan/`          | ArchitectureDetails, FeaturePlanNotice, FeatureProgress, FlowDetails, NewFeatureDialog, SectionApprovalBar, SectionApprovalButton, TaskDetails                                                                                                                                                                                                                                                                                                     |
| `components/markdown/`      | MarkdownEditor, MarkdownView                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `components/ui/`            | ui (shadcn), Breadcrumbs, ConfirmDialog, DragHandle, KeyboardShortcutRecorder, NativeShareButton, PanelTitle, PanelTab, PullToRefresh, ScrollToBottomButton, SwipeActionRow, SwipeableToast, WorkingBorder, ZoomableImage                                                                                                                                                                                                                          |
| `app/shells/`               | AppErrorBoundary, AppPageHeader, AppShell, CommandBar, DesktopTitleBar, GlobalShell, NotificationPopover, PageHeader, PhoneLayout, PhoneProjectPanel, ProjectRightSidebar, ProjectSettingsHeader, ProjectShell                                                                                                                                                                                                                                     |

That covers all 91 current component folders.

## Phases

Run each phase while few agent worktrees are open: moves rewrite imports widely and conflict with open branches. Use `git mv` so history follows the files. Every phase ends with `npm run typecheck`, `npm run lint`, `npm run format:check` and `npm run test`.

1. **Naming and folder rules.**
   - Rename `components/SourceControl/useSourceControlPanel` (the repository status and actions) to `useWorkingTree`. It shares a name with `hooks/useSourceControlPanel` (whether the panel is open).
   - Give the 23 loose files in `hooks/` and `lib/` their own folders.
   - Move tab files into their folders, such as `tabs/DecisionsTab.tsx` to `tabs/DecisionsTab/DecisionsTab.tsx`.
2. **Shared code.**
   - Move `hooks/`, `lib/` and `utils/` into the six `utils/` groups, and the area items into `modules/<area>/lib/`, following the table above.
   - Add the `lib/` layer rule to `tests/architecture.test.ts` and `AGENTS.md`.
   - Switch moved imports to `@agent-center/...`.
   - Done. Items the server, `src/core` or the desktop host also use went to the module's `core/` instead of `lib/`: agentName, chatAttachments and conversationTitle (conversations), agentModels and agentTypeStartModel (providers), providerSetupSteps (project setup), terminalFailureMessage (workspace), gitRemote (source control) and addressSuggestions (browser). `renderTerminalText` loads xterm, so it lives with `WorkspaceTerminal`.
3. **Area UI.** Move components into `modules/<area>/ui/`, one area per commit: handoffs, host update, providers, project setup, source control, workspace, conversations. Then sort the remaining components into `components/plan/`, `components/markdown/` and `components/ui/`.
4. **App frame.** Move `App.tsx`, `main.tsx`, `styles.css`, routing and the shells into `src/app/`.

## Follow-ups each phase must cover

- `tests/architecture.test.ts`: the desktop bridge rule names `src/lib/host`, which becomes `src/utils/host`.
- `AGENTS.md`, `docs/desktop-host.md`, `docs/hq.md` and `docs/phone-access.md` name moved paths, such as `src/lib/host`, `src/utils/api`, `src/hooks/`, `src/components/PhoneLayout` and `src/modules/conversations/ui/PersonalAssistantSidebar/...`.
- `components.json`: its `utils`, `lib` and `hooks` aliases point at the old folders, so `npx shadcn add` puts files there until they are updated.
- `desktop/`: 8 files import `src/lib/...` with relative paths. Confirm the host bundle resolves the alias before switching them, or keep them relative.
- Check that the `tsx` test runner resolves `@agent-center/*` from `tsconfig.json` before relying on it in Node tests.
- `vite.config.ts` roots the Project Wheel build at `src/modules/projectWheel/ui`; it is unaffected, but check any other path a build names.
