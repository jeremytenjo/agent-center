# Agent Center builds

You run two builds of Agent Center while developing it. A distributable production build will come later.

| Build                    | Start it with         | Runs from                                        | Use it for                                                   |
| ------------------------ | --------------------- | ------------------------------------------------ | ------------------------------------------------------------ |
| **Agent Center Preview** | `npm run desktop:dev` | This checkout, live                              | Coding Agent Center. It restarts when its code changes.      |
| **Agent Center**         | `npm run desktop`     | A snapshot of local `main` in `<userData>/host/` | Everything else. Agent edits to the checkout never touch it. |

The two builds are separate apps, with their own names, icons (Preview's is amber), Dock entries and a **Preview** badge in Preview's title bar. You can run both at once. They share your data: the database, the projects list, settings and conversations. Each keeps its own window layouts, browser sessions and Raycast launcher socket. Preview keeps these in `<userData>/builds/dev/`.

On macOS, closing every window or quitting any other way (⌘Q, **Quit** in the Dock menu, ⌘Tab then Q) leaves a build running in the menu bar with no Dock icon (`desktop/quitPolicy`). Only **Quit Agent Center** in the menu bar menu quits it. A system shutdown or logout, and stopping its launcher (SIGTERM), still quit it. The [Project Wheel](project-wheel.md), [phone access](phone-access.md), [job](jobs.md), [Scheduled agent](scheduled-agents.md) and scheduled post schedules keep working in the background. **Open at login** in the wheel's settings starts Agent Center (never Preview) hidden at login.

The Raycast extension (`raycast/`) has a command for each build: **Agent Center** and **Agent Center Preview** (amber icon). **Agent Center Projects** opens a project in Agent Center with Enter, or in Agent Center Preview with ⌘ Enter.

The first `npm run desktop` creates the snapshot of local `main` before it opens, which takes a few minutes.

## Seeing agent changes in Preview

Start Preview once from the main checkout. It watches the checkout and registered Agent Center worktrees under `worktrees/<group>/<id>` in the project's app data folder on matching `ac/<group>/<id>` branches. It combines changes since each branch’s common ancestor with the checkout in a temporary directory under the OS temp folder (deleted when Preview quits), including uncommitted edits, new files and deletions. Vite reloads the UI and the desktop watcher restarts Preview for Electron changes. Removing a worktree or reverting an edit removes its contribution.

The checkout takes priority. If a patch conflicts, Preview logs the skipped worktree in the launch terminal. It also skips worktrees with detected migration changes because both apps use the same database. Preview uses the checkout’s installed dependencies. Changes to the launcher itself need a fresh `npm run desktop:dev`. The [Project Wheel](project-wheel.md) overlay page is loaded from a file, so Preview rebuilds it with `vite build --mode project-wheel --watch` and reloads it the next time the wheel opens. Agent Center builds it into each snapshot. The app's [phone build](phone-access.md) is also served from files, by the phone gateway, so Preview rebuilds it with `vite build --mode phone --watch` and snapshots include it. Both watchers start again when `vite.config.ts` changes, because Vite reads its config only once, and quitting Preview stops them.

Previewing changes leaves Git branches and the everyday app alone.

## Promoting to Agent Center

1. Test the changes in Preview. Click **Promote** beside **New feature** in any project. The number counts pending agent worktrees, including those still being edited.
2. Expand a row to review its commits and files. All eligible changes start selected. Uncheck any you want to leave out, then click **Merge and promote**. Local `main` is always included. To build only the commits already on `main`, clear all the boxes and click **Promote main**.
3. When the build is ready, click **Update** in Agent Center.

Preview builds the combined revision before advancing local `main`. It checks the selected revisions again before publishing. Conflicts, a failed build or changes to the reviewed revisions stop the promotion. No branches are pushed or removed. Unrelated unstaged edits in the checkout stay local. Finish staged changes before merging.

Opening the promotion dialog generates an editable subject for each eligible draft using the Agent Center repository’s **Commit message model** and effort from AI Providers. Only the uncommitted diff is included. You can type your own message while generation runs or if it fails. For app and test files, **Commit and promote** builds the reviewed files and commits them to the agent branch before merging. If those files change, reopen the dialog to review them again. Staged changes and files outside the app and tests need a separate commit. Feature branches still require the feature merge review. Database migrations need separate review before they reach the shared database.

The terminal equivalent, `npm run promote`, builds local `main` directly without merging agent worktrees. Agent Center only offers **Update** after a promotion finishes and a different snapshot is ready. Committing to `main` alone leaves the button hidden.

The new snapshot is built in the background while you keep working, and Agent Center Preview shows its output in a sidebar. Only one update builds at a time, whichever app or terminal asked for it. A promotion never restarts Agent Center by itself: when it is ready, Agent Center shows **Update**, and clicking it restarts Agent Center into the new snapshot as soon as no agent is running. Every project window that was open comes back. Agent Center Preview never restarts for a promotion.

A snapshot Agent Center is still running from is kept on disk until the app moves on. The previous snapshot is kept for **Roll Back**.

## Database migrations

Both builds open the same database, and **every build applies pending migrations when it opens it**, Agent Center Preview included. Before migrating a database that already holds data, Agent Center writes a backup to `backups/pre-migration-<time>.sqlite` beside it. Migrations are immutable once applied, so finish a migration before Preview runs it against your data. To try an unfinished schema change, run Preview against a throwaway profile with `AGENT_CENTER_USER_DATA=<folder> npm run desktop:dev`.

Once Agent Center Preview has applied a migration, the database is newer than Agent Center's code, and that app cannot open it. It then shows **Your database was updated by Agent Center Preview**. Promote a build that includes the migrations. Once the build is ready, **Update now** switches Agent Center to it.

The banner also offers **Update with agent** (in Preview, **Fix with agent**). It opens the Agent Center project and starts a conversation with the built-in **Database Update Agent**, which works in the repository checkout rather than an agent worktree. The agent runs `npm run db:status`, finds the migrations and the branches or commits that contain them, asks you before it merges anything into `main`, and then runs `npm run promote`. When the promotion is ready, click **Update now** in the banner; Agent Center restarts into the new snapshot once the agent has finished its turn, because the updater waits until no agent is running. In Preview, the agent helps you check out the code that has the migrations instead of promoting.
