# Local database

Agent Center keeps one SQLite database per installation and user data profile.
It holds local operational data, including development sessions, activity events,
and processing checkpoints. It is not a source of truth for
anything a repository already stores. Feature definitions, `state.json`,
approvals, verification evidence, conversations, posts and changelogs remain the
authoritative copies in their repositories, and the database must never become
a second, independently edited copy of them. Indexes derived from repository
files must be rebuildable from those files.

## Location

| Situation                    | Database file                                                             |
| ---------------------------- | ------------------------------------------------------------------------- |
| macOS                        | `~/Library/Application Support/agent-center/agent-center.sqlite`          |
| Linux                        | `$XDG_CONFIG_HOME/agent-center/agent-center.sqlite` (default `~/.config`) |
| Windows                      | `%APPDATA%\agent-center\agent-center.sqlite`                              |
| `AGENT_CENTER_USER_DATA` set | `$AGENT_CENTER_USER_DATA/agent-center.sqlite`                             |
| `AGENT_CENTER_DATABASE_PATH` | that absolute file (tests and tooling)                                    |

`resolveDatabasePath` (`src/core/database/resolveDatabasePath`) is the only place
that decides this. It uses the same user data folder as the desktop app
(`resolveUserDataDirectory`), so the desktop, the project servers it spawns, the
CLI and the scripts share the database, and the CLI works without Electron.
Electron Preview runs with its own `AGENT_CENTER_USER_DATA` and so gets its own
database. `npm run dev` without that variable shares the installed app's
database, the same way it shares the app's other user data. The test runner sets
`AGENT_CENTER_DATABASE_PATH` to a temporary file.

The database is refused when its path is inside the active repository
(`AC_ROOT`), and `.gitignore` ignores `*.sqlite` and its `-wal`, `-shm` and
`-journal` sidecars. Keep the database on a local disk: WAL mode needs shared
memory, which network filesystems do not support reliably.

## Using it

```ts
import { getDatabase } from '../core/database/databaseConnection/databaseConnection'
import { runTransaction } from '../core/database/runTransaction/runTransaction'
import { runBatch } from '../core/database/runBatch/runBatch'

const database = getDatabase({}).database
runTransaction({ database, run: () => database.prepare('INSERT ...').run(value) })
runBatch({ database, sql: 'INSERT INTO t (a, b) VALUES (?, ?)', rows })
```

- Use the database only from server code (`src/server`, `src/core`), the CLI
  and scripts. Never from the renderer, and never by exposing SQL over the API.
- `getDatabase` opens one connection per process and file, applies the settings
  below and runs pending migrations on first use. Opening is lazy. Connections
  are closed when the process exits normally (`closeAllDatabases`).
- Always bind values (`?` or `:name`). Never build SQL from data.
- Keep transactions short and synchronous. `runTransaction` rejects a body that
  returns a promise, and nested calls become savepoints.
- Failures are `DatabaseError` (`E_DATABASE`, exit code 8) with a `reason`:
  `invalid_path`, `inside_repository`, `open_failed`, `corrupt`, `busy`,
  `unsupported_filesystem`, `closed`, `transaction_failed`, `migration_invalid`,
  `migration_failed`, `migration_checksum_mismatch`, `newer_than_code`,
  `backup_failed`. Messages and details never include bound values or rows.

## Settings

| Setting                  | Why                                                                   |
| ------------------------ | --------------------------------------------------------------------- |
| `journal_mode = WAL`     | Readers in other processes keep working while one process writes.     |
| `synchronous = NORMAL`   | Corruption-safe in WAL; a power cut can lose only the latest commits. |
| `foreign_keys = ON`      | SQLite leaves them off by default, so every connection turns them on. |
| `busy_timeout = 5000`    | A writer waits up to 5 s for another process before reporting `busy`. |
| `BEGIN IMMEDIATE` writes | Takes the write lock up front, so two processes cannot deadlock.      |

SQLite allows one writer at a time. Several project servers and the CLI can
share the database because writes are short and wait for each other.

Files are created owner-only (`0600`, folder `0700`) on macOS and Linux, and
SQLite gives the `-wal` and `-shm` files the same permissions. The database is
not encrypted; it stays on this machine and nothing sends its contents anywhere.

## Schemas and migrations

Each feature owns its tables. To add some, append a schema to
`src/core/database/databaseSchemas/databaseSchemas.ts`:

```ts
{
  owner: 'agent-sessions', // the owning feature id
  description: 'Agent sessions and their Git correlation',
  migrations: [
    { version: 1, name: 'create sessions', sql: 'CREATE TABLE agent_sessions (...) STRICT' },
  ],
}
```

- Versions start at 1 and go up by one. Never edit or remove a shipped
  migration: add a new version. Applied migrations are checked by SHA-256.
- Migration SQL must not contain `BEGIN`, `COMMIT`, `ROLLBACK` or `END`. The
  runner wraps each migration in its own `BEGIN IMMEDIATE` transaction, rechecks
  the `agent_center_migrations` ledger inside it, applies the SQL and records
  owner, version, name, checksum and time. Processes that start together apply
  each migration exactly once.
- A failing migration is rolled back, later migrations are not attempted, and
  the error names the owner and version. A changed checksum
  (`migration_checksum_mismatch`) or a database migrated by newer code
  (`newer_than_code`) stops before anything changes. The database is never
  deleted or recreated.
- FTS5 is available in the bundled SQLite (`npm run db:status` reports it), so
  a search feature can create `fts5` virtual tables in its own migrations.
- Drizzle is not used yet: the stable `drizzle-orm` release has no
  `node:sqlite` driver, and there are no tables to type. A feature that adopts
  `drizzle-orm/node-sqlite` once it is stable can wrap the same connection and
  register Drizzle Kit's generated SQL as migrations here.

## Development commands

```bash
npm run db:status   # health, settings, FTS5, integrity (quick) and migrations
npm run db:check    # full integrity and foreign key check
npm run db:migrate  # apply pending migrations
npm run db:backup   # online backup to <database folder>/backups/
npm run db:backup -- --output /path/outside/repositories/copy.sqlite
```

These run `ac database <status|check|migrate|backup> --json`; use `ac database`
directly from anywhere, inside a repository or not, with or without the desktop
app running. Output never includes stored rows. `check` exits with code 8 when
the database is damaged. Set `AGENT_CENTER_USER_DATA` or
`AGENT_CENTER_DATABASE_PATH` to target another database. `status` and `check`
never create, migrate or repair the database.

Each project server also answers `GET /api/database/health` with the same
health report (plus its process id). It opens the shared database through
`getDatabase`, so a server and the CLI always agree on the file.

## Backup

`backupDatabase` uses SQLite's online backup API, which copies a consistent
snapshot that includes committed pages still in the WAL. Copying
`agent-center.sqlite` by hand while Agent Center runs can miss them. The backup
is written to a `.partial` file, converted to a single self-contained file,
checked with `integrity_check`, made owner-only and only then renamed into
place. It never overwrites a file or writes inside the repository.

## Recovery

Agent Center never repairs, deletes or recreates a damaged database. When
opening reports `corrupt`, `open_failed` or `unsupported_filesystem`, or
`db:check` reports problems:

1. Quit Agent Center and any `ac` or `npm run db:*` processes.
2. Keep the evidence: move `agent-center.sqlite` and any `-wal` and `-shm`
   files aside together, for example into `damaged-<date>/`. Do not delete the
   `-wal` file on its own; it may hold the latest commits.
3. Restore a backup: copy the newest file from `backups/` to
   `agent-center.sqlite` in the same folder.
4. Run `npm run db:check`, then `npm run db:migrate` to apply migrations added
   since the backup.
5. Rebuild derived indexes from their repositories. Non-rebuildable records
   written after the backup are lost unless the damaged copy can be salvaged
   with the `sqlite3` shell's `.recover` command into a new file.

If there is no backup, step 3 is starting with no database: Agent Center
creates a new empty one on next use. Repository data is unaffected.


## Development activity

The development activity engine uses the canonical project root as its local
repository association. Two paths resolving to the same root share an identity.
Separate checkouts and moved roots have distinct identities.

The engine stores four tables. `activity_projects` maps project IDs to repository
roots. `activity_sessions` ties runtime attempts and feature task runs to agent,
conversation, provider, model, harness, and client identities when observed.
`activity_events` stores versioned events and references. `activity_checkpoints`
records which source files a reconciliation pass has processed.

Server-side callers use `resolveActivityProject`, `ingestActivity`,
`listActivityEvents`, and `readDevelopmentSession` under `src/core/activity`.
Event identity is derived from the project, source, and source record ID.
Replay keeps the original event ID, and a live observation can enrich an event
first seen by reconciliation. Event queries are paginated by time and ID.

Project servers reconcile retained conversations, feature state, and feature
definition creation dates at startup and once per minute. Each successful import
commits its checkpoint with its events. Reconciliation can also be called
directly through `reconcileActivity`. Removed or truncated source records and
provider-only activity that was never written to SQLite can leave gaps. Back
up this database to preserve runtime-only activity.

The activity collector stores record IDs, lifecycle values, and counts. Message
text, tool arguments and output, diffs, and authentication material stay in
their original systems. The live queue logs capture failures locally and retries
in memory.
`pruneRedundantActivity` can remove older runtime tool and file-change detail
in bounded batches while preserving lifecycle events and durable record references.
