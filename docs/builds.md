# Agent Center builds

You run two builds of Agent Center while developing it. A distributable production build will come later.

| Build | Start it with | Runs from | Use it for |
| --- | --- | --- | --- |
| **Agent Center Preview** | `npm run desktop:dev` | This checkout, live | Coding Agent Center. It restarts when its code changes. |
| **Agent Center** | `npm run desktop` | A snapshot of local `main` in `<userData>/host/` | Everything else. Agent edits to the checkout never touch it. |

The two builds are separate apps, with their own names, icons (Preview's is amber), Dock entries and a **Preview** badge in Preview's title bar. You can run both at once. They share your data: the database, the projects list, settings and conversations. Each keeps its own window layouts, browser sessions and Raycast launcher socket. Preview keeps these in `<userData>/builds/dev/`.

The Raycast extension (`raycast/`) has a command for each build: **Agent Center** and **Agent Center Preview** (amber icon). **Agent Center Projects** opens a project in Agent Center with Enter, or in Agent Center Preview with ⌘ Enter.

The first `npm run desktop` creates the snapshot of local `main` before it opens, which takes a few minutes.

## Promoting to Agent Center

When you are happy with what is on local `main`, promote it once. You can do this from any of three places:

- **Agent Center Preview:** click **Promote** beside **New feature** in the title bar of any project, or in the Agent Center project choose **Promote … to Agent Center** from its update menu.
- **Agent Center:** click **Update** beside **New feature**, or in the Agent Center project choose **Update to …** from its update menu.
- **A terminal:** run `npm run promote`.

The new snapshot is built in the background while you keep working, and Agent Center Preview shows its output in a sidebar. Only one update builds at a time, whichever app or terminal asked for it. A promotion never restarts Agent Center by itself: when it is ready, Agent Center shows **Update**, and clicking it restarts Agent Center into the new snapshot as soon as no agent is running. Every project window that was open comes back. An update started from Agent Center itself restarts the same way once it is built. Agent Center Preview never restarts for a promotion.

A snapshot Agent Center is still running from is kept on disk until the app moves on. The previous snapshot is kept for **Roll Back**.

## Database migrations

Both builds open the same database, and **every build applies pending migrations when it opens it**, Agent Center Preview included. Before migrating a database that already holds data, Agent Center writes a backup to `backups/pre-migration-<time>.sqlite` beside it. Migrations are immutable once applied, so finish a migration before Preview runs it against your data. To try an unfinished schema change, run Preview against a throwaway profile with `AGENT_CENTER_USER_DATA=<folder> npm run desktop:dev`.

Once Agent Center Preview has applied a migration, the database is newer than Agent Center's code, and that app cannot open it. It then shows **Your database was updated by Agent Center Preview** with **Update now**. That runs the same background update and restarts into it when it is ready; if a promotion already prepared it, it only restarts. If the migration is not on local `main` yet, merge it first; until then the banner says so and the button stays disabled.

The banner also offers **Update with agent** (in Preview, **Fix with agent**). It opens the Agent Center project and starts a conversation with the built-in **Database Update Agent**, which works in the repository checkout rather than an agent worktree. The agent runs `npm run db:status`, finds the migrations and the branches or commits that contain them, asks you before it merges anything into `main`, and then runs `npm run promote`. When the promotion is ready, click **Update now** in the banner; Agent Center restarts into the new snapshot once the agent has finished its turn, because the updater waits until no agent is running. In Preview, the agent helps you check out the code that has the migrations instead of promoting.
