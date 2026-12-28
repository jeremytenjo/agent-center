# Project configuration

The Agent Center Assistant can help with configuration, Agent Center questions, troubleshooting, upgrades, and fixes or improvements to the Agent Center app itself. It is a chat: its questions and setup progress live in the Project setup conversation in the agents rail, and questions that offer a choice, such as the project's AI provider, render as actions in the message. The conversation opens automatically while the project needs setup or an AI provider.

A project is configured by one tracked `agent-center.config.ts`. Add it at the project root or anywhere inside the project, including a vendored integration such as `integrations/agent-center/agent-center.config.ts`. Agent Center finds it recursively, skips generated folders, and requires exactly one config file. Relative paths always resolve from the project root, not the config file's directory.

A dev command is optional for project setup. You can configure one later in project settings for browser previews.

```ts
import { defineAgentCenterConfig } from '@agent-center/schemas/define'

export default defineAgentCenterConfig({
  preview: {
    npmScript: 'dev',
    envFile: '.env.local',
    env: { APP_MODE: 'development' },
  },
  features: {
    // Feature definitions and state stay in this project.
    path: 'features',
  },
  workspaces: {
    // New standalone conversations get their own worktree.
    agentWorktrees: false,
  },
})
```

- `preview.npmScript` runs the named package.json script, for example `npm run dev`. Agent previews provide their allocated port through `PORT`; the script must honor it to use an agent preview. The legacy `preview.script` option remains available and appends `--port <port>`. For advanced commands, use `preview.command` and `preview.args` together; `{port}` is replaced with the assigned port. Choose only one of these options.
- `preview.envFile` is read from the canonical project, not the worktree, so ignored local environment files do not need to be copied into every agent's checkout. Inline `preview.env` values override the file. Store secrets in the ignored environment file and keep them out of the tracked config.
- `features.path` is relative to the project root and must stay inside it. Feature definitions, each feature's committed `state.json` and `merge-reviews.json`, and plan diffs all live under it. Feature agents and chat attachments are machine-local, in the project's app data folder. Changing the path does not move existing data.
- `workspaces.agentWorktrees` controls whether new standalone conversations get their own worktree. Feature agents keep sharing their feature workspace.

The file is parsed statically and never executed. Literals, local constants, relative imports inside the project, and `defineAgentCenterConfig` are supported; functions, `process.env`, and other expressions produce diagnostics. Project settings shows the discovered file, effective values, and diagnostics.

The `@agent-center/schemas/define` import is provided by Agent Center, not by a registry. When the config imports it, or the project already has a features directory, Agent Center installs a types-only copy of `packages/schemas` into the project's `node_modules` so `tsc`, editors, and the in-app diagnostics resolve it. The contract covers `defineAgentCenterConfig` and the feature-definition helpers (`defineFeature`, `defineTask`, `defineRubric`, `defineEvaluation`, `defineProductionEvaluation`, `defineDecision`). The copy is stamped with the Agent Center version and a content hash, and it is refreshed the next time the project opens. `npm install` removes the copy; reopen the project to restore it. A package already installed from a registry is never overwritten.

`.agent-center.json` and `.agent-center.local.json` are no longer read. Remove them after moving their settings to `agent-center.config.ts`. The configured environment file must be inside the project. Dock layouts and entered routes are saved per project. Some authentication flows require an external browser.

Existing agent sessions retain their session identifiers when assigned a worktree. Worktrees start from committed project code: uncommitted changes in the original checkout remain there and are not copied into an agent's worktree. Previously pruned feature workspaces stay pruned.

Agent Center no longer reads the former Feature Manager names. Run `npm run migrate:agent-center -- --root <project-path>` once for a project created by an older build; it renames every state directory, rewrites the schema import in `agent-center.config.ts`, and updates stored agent types and conversation snapshots. The migration is idempotent and accepts `--dry-run`.
