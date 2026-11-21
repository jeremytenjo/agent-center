# Agent Center

Agent Center is a local desktop application for working with agents in Git projects. It runs independently of the projects it manages. Project feature definitions and runtime state remain in the project.

## Development

Requires Git, Node.js and npm. Install dependencies and start the desktop app:

```sh
npm install
npm run desktop
```

The home page lists your projects. Choose **Create project** to create a Git repository, or **Add existing project** to register and open an existing repository. Select a listed project to open its agents and workspace; use **Projects** in the workspace header to return to the list.

The Agent Center menu-bar icon lists your projects and the active project's preview servers. You can open a project or stop and restart an agent's preview from the menu; restarting retains that agent's port. Closing the window keeps Agent Center running in the menu bar. Choose **Quit Agent Center** from the menu to stop its servers and exit.

The workspace Terminal tab opens a shell in the project's root directory. Use the plus button to add shells, and drag their tabs to rearrange or split them. Terminal sessions survive a workspace reload while the project server is running; use **Restart terminal** if a shell exits.

Select an agent and choose **Preview**. Agent Center starts the project's `web` npm script, or `dev` when no `web` script exists, with `--port <port>`. It displays the result in an Electron browser view. Additional tabs can use the same agent server. The project must have its dependencies and development environment configured. General and feature agents use individual Git worktrees.

For a project that needs a different command, add a tracked `.agent-center.json` in the project root. `{port}` is replaced with the assigned port:

```json
{ "preview": { "command": "npm", "args": ["run", "start", "--", "--port", "{port}"] } }
```

For local preview environment values, add `.agent-center.local.json` to the project root and ensure it is excluded from Git. The optional `envFile` is read from the canonical project, not the worktree, so ignored local environment files do not need to be copied into every agent's checkout. Inline `env` entries override values from the file:

```json
{ "preview": { "envFile": ".env.local", "env": { "APP_MODE": "development" } } }
```

Agent Center passes these values to the preview process. Store secrets only in ignored local files and keep them out of `.agent-center.json`. The configured environment file must be inside the project. Dock layouts and entered routes are saved per project. Some authentication flows require an external browser.

Existing agent sessions retain their session identifiers when assigned a worktree. Worktrees start from committed project code: uncommitted changes in the original checkout remain there and are not copied into an agent's worktree. Previously pruned feature workspaces stay pruned.

`npm run typecheck` checks types, `npm test` runs the integration tests, and `npm run build` builds the React UI. The earlier Feature Manager reference is in [docs/feature-manager-reference.md](docs/feature-manager-reference.md).

Run `npm run lint` to check code with Oxlint, or `npm run lint:fix` to apply its safe fixes. Run `npm run format:check` to check formatting with Oxfmt, or `npm run prettify` (also available as `npm run format`) to write formatting changes. The formatter excludes `features/` to avoid changing authored feature plans during a repository-wide format. Existing lint warnings and formatting differences can be addressed incrementally.
