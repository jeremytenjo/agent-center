# Using Agent Center

The home page lists your projects. Choose **Create project** to create a Git repository, or **Add existing project** to register and open an existing repository. Select a listed project to open its agents and workspace; use **Projects** in the workspace header to return to the list.

Every project page keeps a full-height, resizable Agents rail on the left, so conversations stay reachable from the project home, settings, and workspace. Toggle the rail with **Cmd/Ctrl+B** or the title-bar button. The Agent Center Assistant is a built-in `setup-assistant` agent type that every project has automatically; its "Project setup" conversation shows the setup progress and opens automatically while the project needs setup or an AI provider.

The Agent Center menu-bar icon lists your projects and the active project's preview servers. You can open a project or stop and restart an agent's preview from the menu; restarting retains that agent's port. Closing the window keeps Agent Center running in the menu bar. Choose **Quit Agent Center** from the menu to stop its servers and exit.

The workspace Terminal tab opens a shell in the project's root directory. Use the plus button to add shells, and drag their tabs to rearrange or split them. Terminal sessions survive a workspace reload while the project server is running; use **Restart terminal** if a shell exits.

Select an agent and choose **Preview**. Agent Center starts the project's `web` npm script, or `dev` when no `web` script exists, with `--port <port>`. It displays the result in an Electron browser view. Additional tabs can use the same agent server. The project must have its dependencies and development environment configured. General and feature agents use individual Git worktrees.

