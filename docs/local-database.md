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

### Isolation

- **Tests never open your database.** Every database open checks whether the
  process is a test (node:test's `NODE_TEST_CONTEXT`, Vitest, Playwright
  workers, `npm run test*`, `--test`, a `*.test.ts` or `*.spec.ts` script, or
  the repository's own `AGENT_CENTER_TEST=1`; children inherit these). A test
  that would open the installation's `agent-center.sqlite` or
  `activity-ingestion.sqlite` fails with `test_isolation_required` before
  anything touches the disk. There is no fallback. `npm run test` and
  `tests/setupTestEnv.ts` set temporary paths; the desktop test fixture sets
  `AGENT_CENTER_DATABASE_PATH` and `AGENT_CENTER_ACTIVITY_SPOOL` under the
  test's own user data folder.
- **A development checkout never migrates your primary database by itself.**
  Code that runs from a Git working checkout (`npm run dev`,
  `npm run desktop:source`, an `ac` command from the repository), rather than
  from a host snapshot in `<userData>/host/`, refuses to open the primary
  database while it has pending migrations
  (`development_migration_refused`). Unfinished migrations written during
  development, or hot-reloaded into a running server, can therefore not become
  permanent in your data. Apply final migrations deliberately with
  `npm run db:migrate`, or set `AGENT_CENTER_ALLOW_DEVELOPMENT_MIGRATIONS=1`.
  An isolated profile (`AGENT_CENTER_USER_DATA` or
  `AGENT_CENTER_DATABASE_PATH`) is never affected; use one to try schema
  changes. A database that is already current opens normally, and the
  snapshot-run desktop app migrates as before.
- **Before migrating, a backup.** When a database that already holds migrated
  data has pending migrations, `getDatabase` first writes
  `backups/pre-migration-<time>.sqlite` beside it (`VACUUM INTO`, which
  includes committed WAL pages). If the copy fails, no migration runs. A new,
  empty database is not copied. Backups are never deleted automatically.

`resolveDatabasePath` (`src/core/database/resolveDatabasePath`) is the only place
that decides this. It uses the same user data folder as the desktop app
(`resolveUserDataDirectory`), so the desktop, the project servers it spawns, the
CLI and the scripts share the database, and the CLI works without Electron.
Electron Preview runs with its own `AGENT_CENTER_USER_DATA` and so gets its own
database. `npm run dev` without that variable shares the installed app's
database, the same way it shares the app's other user data, but it cannot
migrate it (see Isolation). The test runner sets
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
  `backup_failed`, `test_isolation_required`, `development_migration_refused`.
  Messages and details never include bound values or rows.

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
  the error names the owner and version. A checksum mismatch names the owner
  and the mismatched versions (`details.versions`). A changed checksum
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

To check a backup without touching your data, copy it to a new folder and open
the copy there (`AGENT_CENTER_DATABASE_PATH=/tmp/check/agent-center.sqlite
npm run db:check`). Never restore over a database that a running Agent Center
has open. `tests/databaseIsolation.test.ts` restores a backup into an isolated
copy and checks integrity and foreign keys.

### Faults the tests inject

`tests/databaseFaultInjection.test.ts` injects faults into synthetic files
only:

- **A process killed during an upgrade.** A child process migrates a
  populated database and is killed with `SIGKILL` at delays from 0 to 1,200
  ms. The kills land before the backup, during `VACUUM INTO`, inside the
  migration transaction, and after commit. Every time, the file passes
  `integrity_check` and holds either all of the old version or all of the new
  one. The next open finishes the upgrade after a complete backup. An
  interrupted copy keeps its `.partial` name (and SQLite's `-journal` for it),
  so it never looks like a backup. These leftovers are not cleaned up
  automatically. Delete them by hand once no Agent Center process is running.
- **A full disk.** A SQLite page limit raises `SQLITE_FULL`. A migration
  rolls back with `migration_failed` and the ledger unchanged. A handoff
  write that does not fit leaves no part of itself behind. With room again,
  both succeed.
- **A backup that cannot be written.** Migration stops with `backup_failed`
  before any change.

## Troubleshooting

- **`migration_checksum_mismatch`.** The code's migration for the named owner
  and version differs from the one your database applied. Restore the
  original migration text from Git; never edit an applied migration, rewrite
  the ledger or drop tables. The database was not changed.
- **`development_migration_refused`.** You are running from a development
  checkout that has migrations your database has not applied. If they are
  final, run `npm run db:migrate` (it backs up first). If they are not, use
  an isolated profile: `AGENT_CENTER_USER_DATA=~/agent-center-dev npm run dev`.
- **`test_isolation_required`.** A test tried to open your database. Run it
  through `npm run test`, or import `tests/setupTestEnv.ts`
  (`node --import tsx --import ./tests/setupTestEnv.ts --test <file>`).
- **`newer_than_code`.** Your database was migrated by newer code, often a
  development checkout. Update the app (`npm run host:update`).

## Agent handoffs

The `handoffs` schema stores Manager initiatives, their authorizations,
handoffs, revisions, runs, deliveries and events. These are non-rebuildable
operational records that `db:backup` covers. They refer to conversations by id
and never copy transcripts. See [Agent handoffs](./agent-handoffs.md).

## Development activity

### Project identity

Activity has a permanent project ID. The migration keeps every existing ID
and adds its known checkout as a location, so event IDs, sessions, and
checkpoints retain their original associations. New projects receive a UUID.
A rename or same-filesystem move is recognized through local checkout evidence.
Each independent checkout and linked worktree starts with its own identity.
Git checkout metadata can support relocation, and the project list uses a
hashed remote hint to identify candidates for manual review.

Run `npm run ac -- activity projects --root <new-path>` to find the original
ID, then run `npm run ac -- activity reassociate <project-id> --root <new-path>`.
Use explicit reassociation for copies across filesystems, moves made before the
migration observes the old location, or ambiguous matches. Reassociation changes
where future activity goes. Any previously registered destination project keeps
its separate history.

### Conversation history and deletion

SQLite stores one private, normalized record per meaningful user message or
agent response. It keeps message and session IDs, source, timestamps, and
source order where available. Feature state and conversation files retain their
existing limits. The engine stages older messages before Agent Center evicts
them and imports retained messages incrementally. Tool inputs and outputs,
attachment files, diffs, and runtime configuration stay in their original
systems. Capture also redacts common credential forms in message text.

Permanent deletion through the existing conversation and feature-agent delete
actions clears preserved text, removes pending copies, and records a tombstone
to prevent stale replay. It retains session identities and explicit approvals.
Archiving and disappearance of a source file retain preserved history.
Successful deletion requires the primary database and intake to record the
purge. Original provider transcripts, feature verification evidence, and
existing backup files remain subject to their own retention policies. Local
database backups may contain private message text.

Use `listConversationContext`, scoped `listActivityEvents`, or
`readDevelopmentSession` for completeness. Status describes the observed
capture window, partial or historical coverage, or pending reconciliation.
Source availability, truncation, and the observed timestamp boundaries are
reported separately. A complete observed window describes what the collector
observed while active. It cannot establish earlier provider history.

### Intake, reconciliation, and retention

The companion `activity-ingestion.sqlite` file lives in the same user profile
by default. `AGENT_CENTER_ACTIVITY_SPOOL` can set a private absolute path
also outside the project. The intake commits batches with SQLite FULL
synchronization before returning a capture receipt. It retains uncommitted
batches during primary database failures, with capacity for 8,192 batches and
128 MiB of pending payload. It reserves extra space for deletion records.
If staging is unavailable, capture attempts a direct durable commit to the
primary database. Committed batches are removed, and malformed or permanently invalid records
leave diagnostic counts and reasons. Replay preserves the original normalized
event and message IDs.

Use `npm run ac -- activity status --root <path>` to see backlog age, size,
and rejection counts. Use `activity reconcile` to retry intake and scan
retained sources. Reconciliation runs at startup, on targeted file changes,
and with a five-minute fallback. A project lease prevents overlapping scans.
Unchanged source stamps bypass parsing and historical inserts. SQLite stores
each successful import and its checkpoint in one transaction.

Capture can have gaps if the process exits before a batch reaches intake,
both storage locations fail, the intake fills, or a source disappears before
observation. Native streamed text becomes a preserved message when a response
is finalized. Automatic intake replay follows the observed local checkout.
Keep the original profile and intake file when recovering pending activity.

`activity prune --days <days>` removes up to 1,000 expired transient runtime
records per invocation. It defaults to 30 days and preserves messages,
sessions, approvals, and file-change evidence with durable references.

### Local benchmark

A synthetic run on the development machine imported 40 retained conversation
files across four projects, with 200 messages per file and 519 characters of
text per message. The first import took 0.93 seconds. Five unchanged scans
took 3.1 to 3.7 milliseconds each across all four projects and parsed zero
transcript files. A targeted scan of one changed source took 1.6 milliseconds.
Staging and committing one additional reply took 4.3 milliseconds and increased
the preserved count to 8,001 messages. After closing both databases, the
primary file was 24.7 MiB and the drained intake file was 56 KiB.
