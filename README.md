# Agent Center

Agent Center is a local desktop application for working with agents in Git projects. It runs independently of the projects it manages. Project feature definitions and runtime state remain in the project.

## Development

Requires Git, Node.js and npm. Install dependencies and start the desktop app:

```sh
npm install
npm run desktop
```

The home page lists your projects. Choose **Create project** to create a Git repository, or **Add existing project** to register and open an existing repository. Select a listed project to open its agents and workspace; use **Projects** in the workspace header to return to the list.

Every project page keeps a full-height, resizable Agents rail on the left, so conversations stay reachable from the project home, settings, and workspace. Toggle the rail with **Cmd/Ctrl+B** or the title-bar button. The Agent Center Assistant is a built-in `setup-assistant` agent type that every project has automatically; its "Project setup" conversation shows the setup progress and opens automatically while the project needs setup or an AI provider.

The Agent Center menu-bar icon lists your projects and the active project's preview servers. You can open a project or stop and restart an agent's preview from the menu; restarting retains that agent's port. Closing the window keeps Agent Center running in the menu bar. Choose **Quit Agent Center** from the menu to stop its servers and exit.

The workspace Terminal tab opens a shell in the project's root directory. Use the plus button to add shells, and drag their tabs to rearrange or split them. Terminal sessions survive a workspace reload while the project server is running; use **Restart terminal** if a shell exits.

Select an agent and choose **Preview**. Agent Center starts the project's `web` npm script, or `dev` when no `web` script exists, with `--port <port>`. It displays the result in an Electron browser view. Additional tabs can use the same agent server. The project must have its dependencies and development environment configured. General and feature agents use individual Git worktrees.

## Project configuration

The Agent Center Assistant can help with configuration, Agent Center questions, troubleshooting, upgrades, and fixes or improvements to the Agent Center app itself. It is a chat: its questions and setup progress live in the Project setup conversation in the agents rail, and questions that offer a choice, such as the project's AI provider, render as actions in the message. The conversation opens automatically while the project needs setup or an AI provider.

A project is configured by one tracked `agent-center.config.ts`. Add it at the project root or anywhere inside the project, including a vendored integration such as `integrations/agent-center/agent-center.config.ts`. Agent Center finds it recursively, skips generated folders, and requires exactly one config file. Relative paths always resolve from the project root, not the config file's directory.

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
- `features.path` is relative to the project root and must stay inside it. Feature definitions, each feature's `.agent-center/state.json`, attachments, and plan diffs all live under it. Changing the path does not move existing data.
- `workspaces.agentWorktrees` controls whether new standalone conversations get their own worktree. Feature agents keep sharing their feature workspace.

The file is parsed statically and never executed. Literals, local constants, relative imports inside the project, and `defineAgentCenterConfig` are supported; functions, `process.env`, and other expressions produce diagnostics. Project settings shows the discovered file, effective values, and diagnostics.

The `@agent-center/schemas/define` import is provided by Agent Center, not by a registry. When the config imports it, or the project already has a features directory, Agent Center installs a types-only copy of `packages/schemas` into the project's `node_modules` so `tsc`, editors, and the in-app diagnostics resolve it. The contract covers `defineAgentCenterConfig` and the feature-definition helpers (`defineFeature`, `defineTask`, `defineRubric`, `defineEvaluation`, `defineProductionEvaluation`, `defineDecision`). The copy is stamped with the Agent Center version and a content hash, and it is refreshed the next time the project opens. `npm install` removes the copy; reopen the project to restore it. A package already installed from a registry is never overwritten.

`.agent-center.json` and `.agent-center.local.json` are no longer read. Remove them after moving their settings to `agent-center.config.ts`. The configured environment file must be inside the project. Dock layouts and entered routes are saved per project. Some authentication flows require an external browser.

Existing agent sessions retain their session identifiers when assigned a worktree. Worktrees start from committed project code: uncommitted changes in the original checkout remain there and are not copied into an agent's worktree. Previously pruned feature workspaces stay pruned.

Agent Center no longer reads the former Feature Manager names. Run `npm run migrate:agent-center -- --root <project-path>` once for a project created by an older build; it renames every state directory, rewrites the schema import in `agent-center.config.ts`, and updates stored agent types and conversation snapshots. The migration is idempotent and accepts `--dry-run`.

`npm run typecheck` checks types, `npm test` runs the integration tests, and `npm run build` builds the React UI. The feature-model reference is in [docs/agent-center-reference.md](docs/agent-center-reference.md).

Run `npm run lint` to check code with Oxlint, or `npm run lint:fix` to apply its safe fixes. Run `npm run format:check` to check formatting with Oxfmt, or `npm run prettify` (also available as `npm run format`) to write formatting changes. The formatter excludes `features/` to avoid changing authored feature plans during a repository-wide format. Existing lint warnings and formatting differences can be addressed incrementally.
