# Agent Center builds

You run two builds of Agent Center while developing it. A distributable production build will come later.

| Build | Start it with | Runs from | Use it for |
| --- | --- | --- | --- |
| **Agent Center Dev** | `npm run desktop:dev` | This checkout, live | Coding Agent Center. It restarts when its code changes. |
| **Agent Center** (everyday) | `npm run desktop` | A snapshot of local `main` in `<userData>/host/` | Everything else. Agent edits to the checkout never touch it. |

The two builds are separate apps, with their own names, icons (Dev's is amber), Dock entries and a **Dev** badge in Dev's title bar. You can run both at once. They share your data: the database, the projects list, settings and conversations. Each keeps its own window layouts, browser sessions and Raycast launcher socket. Dev keeps these in `<userData>/builds/dev/`.

The Raycast extension (`raycast/`) has a command for each build: **Open Agent Center** (the everyday app) and **Open Agent Center Dev** (amber icon). **Agent Center Projects** opens a project in Agent Center with Enter, or in Agent Center Dev with ⌘ Enter.

Without a snapshot yet, `npm run desktop` starts Agent Center Dev. Run `npm run promote` once to create the everyday build.

## Promoting to the everyday app

When you are happy with what is on local `main`, promote it once. You can do this from any of three places:

- **Agent Center Dev:** open the Agent Center project and choose **Promote … to Agent Center** in the title bar.
- **The everyday app:** choose **Update to …** in the title bar.
- **A terminal:** run `npm run promote`.

The new snapshot is built in the background while you keep working. Only one update builds at a time, whichever app or terminal asked for it. When it is ready, the everyday app restarts into it as soon as no agent is running, and every project window that was open comes back. Agent Center Dev never restarts for a promotion.

A snapshot the everyday app is still running from is kept on disk until the app moves on. The previous snapshot is kept for **Roll Back**.

## Database migrations

Both builds open the same database, and **every build applies pending migrations when it opens it**, Agent Center Dev included. Before migrating a database that already holds data, Agent Center writes a backup to `backups/pre-migration-<time>.sqlite` beside it. Migrations are immutable once applied, so finish a migration before Dev runs it against your data. To try an unfinished schema change, run Dev against a throwaway profile with `AGENT_CENTER_USER_DATA=<folder> npm run desktop:dev`.

Once Agent Center Dev has applied a migration, the database is newer than the everyday app's code, and that app cannot open it. It then shows **Your database was updated by Agent Center Dev** with **Update now**. That runs the same background update and restarts into it when it is ready. If the migration is not on local `main` yet, merge it first; until then the banner says so and the button stays disabled.

The banner also offers **Update with agent** (in Dev, **Fix with agent**). It opens the Agent Center project and starts a conversation with the built-in **Database Update Agent**, which works in the repository checkout rather than an agent worktree. The agent runs `npm run db:status`, finds the migrations and the branches or commits that contain them, asks you before it merges anything into `main`, and then runs `npm run promote`. The everyday app restarts into the new snapshot once the agent finishes its turn, because the updater waits until no agent is running. In Dev, the agent helps you check out the code that has the migrations instead of promoting.
