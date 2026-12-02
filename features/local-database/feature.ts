import { defineFeature } from '@agent-center/schemas/define'

export default defineFeature({
  "id": "local-database",
  "title": "Local database infrastructure",
  "status": "draft",
  "description": "Add one private, local SQLite database per Agent Center installation, with shared connection, migration, transaction, backup and health utilities for future features.",
  "discovery": {
    "problem": "Upcoming features (agent sessions, development activity, Git correlation, knowledge records, search indexes, writing profiles and content jobs) need efficient local querying, relationships, deduplication and incremental processing. Agent Center has only JSON files today, so each feature would otherwise invent its own storage, locking and recovery.",
    "targetUsers": [
      "Agent Center maintainers",
      "Agent Center users"
    ],
    "userNeeds": [
      {
        "id": "UN-01",
        "description": "Build future features on one shared, reliable local store with schema migrations, transactions and consistent access from the server and CLI.",
        "role": "Agent Center maintainer",
        "painPoint": "Every feature would otherwise reimplement storage, locking, migration and recovery."
      },
      {
        "id": "UN-02",
        "description": "Keep private development data on this machine, outside project repositories, and recoverable without data loss.",
        "role": "Agent Center user",
        "painPoint": "Operational data written into a repository could be committed or shared by accident."
      }
    ],
    "desiredOutcome": "Agent Center has a single private SQLite database in its application data folder, opened through one shared core module that applies settings, runs versioned migrations, handles transactions and backups, and reports health, while repository-backed artifacts stay authoritative.",
    "evidence": [
      {
        "id": "EV-01",
        "description": "Electron 45 runs Node 24.22.3 and the CLI runs Node 26; both expose node:sqlite with SQLite 3.54.1, FTS5 and the online backup API.",
        "source": "Repository observation: ELECTRON_RUN_AS_NODE=1 node_modules/.bin/electron and node probes",
        "type": "observation"
      },
      {
        "id": "EV-02",
        "description": "Desktop resolves its user data folder with AGENT_CENTER_USER_DATA or Electron's default (desktop/hostSnapshot defaultUserData), and Electron Preview sets AGENT_CENTER_USER_DATA so it never shares the host's data.",
        "source": "Repository observation: desktop/main.ts, desktop/hostSnapshot/hostSnapshot.ts, src/server/electronPreview/electronPreview.ts",
        "type": "observation"
      },
      {
        "id": "EV-03",
        "description": "Project servers run as Vite child processes of Electron with ELECTRON_RUN_AS_NODE=1, so database access there stays outside the renderer and the Electron main process.",
        "source": "Repository observation: desktop/main.ts loadProject",
        "type": "observation"
      },
      {
        "id": "EV-04",
        "description": "The stable drizzle-orm release (0.45.4) has no node:sqlite driver; only 1.0 beta tags export drizzle-orm/node-sqlite.",
        "source": "Repository observation: npm view drizzle-orm exports",
        "type": "observation"
      }
    ],
    "assumptions": [
      {
        "id": "AS-01",
        "description": "node:sqlite remains available and stable enough in the Node versions shipped by supported Electron and CLI runtimes.",
        "status": "unvalidated",
        "impact": "critical",
        "validationPlan": "Runtime compatibility evaluation runs the database utilities under the CLI Node and Electron's Node."
      },
      {
        "id": "AS-02",
        "description": "One writer at a time with WAL and a busy timeout is sufficient for concurrent local Agent Center processes.",
        "status": "unvalidated",
        "impact": "moderate",
        "validationPlan": "Concurrent connection and concurrent migration tests."
      }
    ],
    "openQuestions": [],
    "constraints": [
      "Database files never live inside a project repository and are ignored by Git.",
      "Repository-backed feature definitions, state, approvals, evidence, conversations, posts and changelogs remain authoritative and are not migrated.",
      "Database access stays server-side and in trusted CLI code; no SQL endpoint is exposed to the renderer.",
      "No new backend service and no second SQLite driver."
    ],
    "nonGoals": [
      "Domain tables for sessions, activity, Git, knowledge, search, writing profiles, content or publishing.",
      "External agent integrations, transcript collection, content generation or Content Studio.",
      "Database visualization, Drizzle Studio, analytics, embeddings or vector search.",
      "A user-facing backup interface or encryption.",
      "Creating content/ directories."
    ],
    "successMetrics": [
      {
        "id": "SM-01",
        "name": "Infrastructure reliability",
        "description": "Database creation, migration, transaction, concurrency, backup and integrity behaviour is covered by passing automated tests.",
        "type": "quality",
        "measurement": "npm run test, typecheck and lint pass; runtime compatibility evaluation passes under Electron's Node."
      }
    ]
  },
  "requirements": [
    {
      "id": "REQ-01",
      "title": "Shared database location",
      "description": "Resolve one database file, agent-center.sqlite, inside Agent Center's application data folder through a shared resolver that follows AGENT_CENTER_USER_DATA isolation, allows an explicit override for tests, and works when Electron is not running.",
      "priority": "must",
      "userNeedIds": [
        "UN-01",
        "UN-02"
      ]
    },
    {
      "id": "REQ-02",
      "title": "Connection lifecycle and settings",
      "description": "Open the database through one initialization path that applies WAL, foreign keys, busy timeout and synchronous settings, reuses one connection per process and path, and closes cleanly on shutdown.",
      "priority": "must",
      "userNeedIds": [
        "UN-01"
      ]
    },
    {
      "id": "REQ-03",
      "title": "Versioned migrations",
      "description": "Let each feature register an owned schema with ordered SQL migrations; apply pending migrations deterministically and atomically, record them with checksums, tolerate concurrent processes, and fail with actionable errors without deleting or recreating the database.",
      "priority": "must",
      "userNeedIds": [
        "UN-01",
        "UN-02"
      ]
    },
    {
      "id": "REQ-04",
      "title": "Transactions and structured errors",
      "description": "Provide transaction and batched-write helpers with rollback, and map SQLite failures to structured database errors that do not expose stored values.",
      "priority": "must",
      "userNeedIds": [
        "UN-01"
      ]
    },
    {
      "id": "REQ-05",
      "title": "Privacy and repository boundaries",
      "description": "Restrict database files to the current user where supported, refuse database or backup paths inside a project repository, ignore SQLite files in Git, and keep access in trusted server and CLI code.",
      "priority": "must",
      "userNeedIds": [
        "UN-02"
      ]
    },
    {
      "id": "REQ-06",
      "title": "Backup, integrity and health",
      "description": "Create consistent online backups that include committed WAL content, validate integrity, detect corrupted or failed initialization without destructive recovery, report health including FTS5 availability, and document recovery.",
      "priority": "must",
      "userNeedIds": [
        "UN-02"
      ]
    },
    {
      "id": "REQ-07",
      "title": "Runtime compatibility",
      "description": "Work under the CLI's Node runtime and Electron's Node runtime used by project servers without native modules, and keep existing Agent Center workflows passing.",
      "priority": "must",
      "userNeedIds": [
        "UN-01"
      ]
    }
  ],
  "acceptanceCriteria": [
    {
      "id": "AC-01",
      "description": "The resolver returns <userData>/agent-center.sqlite, honours AGENT_CENTER_USER_DATA and AGENT_CENTER_DATABASE_PATH, matches desktop's user data default, and tests run against a temporary database.",
      "requirementIds": [
        "REQ-01"
      ],
      "verification": {
        "type": "automated",
        "method": "Path resolution and test-isolation tests in tests/localDatabase.test.ts."
      }
    },
    {
      "id": "AC-02",
      "description": "Opening creates the database with WAL, foreign keys, busy timeout and synchronous NORMAL; repeated access reuses one connection; closing releases it and a later access reopens.",
      "requirementIds": [
        "REQ-02"
      ],
      "verification": {
        "type": "automated",
        "method": "Initialization, repeated initialization and shutdown tests."
      }
    },
    {
      "id": "AC-03",
      "description": "Registered migrations apply once in order, repeat runs are no-ops, concurrent processes apply each migration exactly once, a failing migration rolls back and preserves data, and changed checksums or newer databases are reported without changes.",
      "requirementIds": [
        "REQ-03"
      ],
      "verification": {
        "type": "automated",
        "method": "Migration tests in tests/databaseMigrations.test.ts, including a two-process race."
      }
    },
    {
      "id": "AC-04",
      "description": "A throwing transaction rolls back, batched writes commit atomically, foreign keys are enforced, a locked writer yields a busy error after the timeout, and error messages omit bound values.",
      "requirementIds": [
        "REQ-04"
      ],
      "verification": {
        "type": "automated",
        "method": "Transaction, foreign key, concurrency and error tests."
      }
    },
    {
      "id": "AC-05",
      "description": "Database and backup files are created with owner-only permissions on POSIX, paths inside a repository root are refused, and .gitignore ignores SQLite database and sidecar files.",
      "requirementIds": [
        "REQ-05"
      ],
      "verification": {
        "type": "automated",
        "method": "Permission and repository boundary tests plus git check-ignore."
      }
    },
    {
      "id": "AC-06",
      "description": "A backup taken while WAL holds uncommitted-to-main-file writes contains them and passes integrity; integrity and health inspection report status, migrations and FTS5; a corrupted file is reported and left untouched.",
      "requirementIds": [
        "REQ-06"
      ],
      "verification": {
        "type": "automated",
        "method": "Backup, integrity, health and corruption tests in tests/databaseBackup.test.ts."
      }
    },
    {
      "id": "AC-07",
      "description": "The database development scripts run under the CLI Node and under Electron's Node in run-as-node mode, and the full test suite, typecheck, lint and build pass.",
      "requirementIds": [
        "REQ-07"
      ],
      "verification": {
        "type": "automated",
        "method": "tests/databaseRuntime.test.ts plus npm run test, typecheck, lint and build."
      }
    }
  ],
  "screens": [],
  "flows": [],
  "tasks": [
    {
      "id": "T-01",
      "title": "Database location, connection and transactions",
      "description": "Add the shared user data and database path resolvers, the single open routine with settings and permissions, structured database errors, transaction and batch helpers, Git ignores and test isolation.",
      "dependsOn": [],
      "acceptanceCriteria": [
        "AC-01",
        "AC-02",
        "AC-04",
        "AC-05"
      ],
      "requirementIds": [
        "REQ-01",
        "REQ-02",
        "REQ-04",
        "REQ-05"
      ],
      "screenIds": [],
      "decisionIds": [
        "D-01",
        "D-03",
        "D-04"
      ],
      "rubricCriteria": [
        "RC-01",
        "RC-02",
        "RC-04"
      ],
      "files": [
        {
          "path": "src/core/storage/resolveUserDataDirectory/resolveUserDataDirectory.ts",
          "operation": "create"
        },
        {
          "path": "desktop/hostSnapshot/hostSnapshot.ts",
          "operation": "modify"
        },
        {
          "path": "src/core/errors/AgentCenterError.ts",
          "operation": "modify"
        },
        {
          "path": "src/core/database/databaseError/databaseError.ts",
          "operation": "create"
        },
        {
          "path": "src/core/database/resolveDatabasePath/resolveDatabasePath.ts",
          "operation": "create"
        },
        {
          "path": "src/core/database/openDatabase/openDatabase.ts",
          "operation": "create"
        },
        {
          "path": "src/core/database/runTransaction/runTransaction.ts",
          "operation": "create"
        },
        {
          "path": "src/core/database/runBatch/runBatch.ts",
          "operation": "create"
        },
        {
          "path": "tests/setupTestEnv.ts",
          "operation": "modify"
        },
        {
          "path": ".gitignore",
          "operation": "modify"
        },
        {
          "path": "tests/localDatabase.test.ts",
          "operation": "create"
        }
      ],
      "complexity": "medium"
    },
    {
      "id": "T-02",
      "title": "Schema registry, migrations and connection lifecycle",
      "description": "Add feature-owned schema registration, the migration runner with checksums and concurrency safety, and the per-process connection that migrates on first use and closes on shutdown.",
      "dependsOn": [
        "T-01"
      ],
      "acceptanceCriteria": [
        "AC-02",
        "AC-03"
      ],
      "requirementIds": [
        "REQ-02",
        "REQ-03"
      ],
      "screenIds": [],
      "decisionIds": [
        "D-02",
        "D-05"
      ],
      "rubricCriteria": [
        "RC-01",
        "RC-04"
      ],
      "files": [
        {
          "path": "src/core/database/databaseSchemas/databaseSchemas.ts",
          "operation": "create"
        },
        {
          "path": "src/core/database/migrateDatabase/migrateDatabase.ts",
          "operation": "create"
        },
        {
          "path": "src/core/database/databaseConnection/databaseConnection.ts",
          "operation": "create"
        },
        {
          "path": "tests/databaseMigrations.test.ts",
          "operation": "create"
        }
      ],
      "complexity": "medium"
    },
    {
      "id": "T-03",
      "title": "Backup, integrity, health and development commands",
      "description": "Add online backups with validation, integrity checks, health inspection with FTS5 detection, the db package scripts, runtime compatibility tests and the recovery documentation.",
      "dependsOn": [
        "T-02"
      ],
      "acceptanceCriteria": [
        "AC-05",
        "AC-06",
        "AC-07"
      ],
      "requirementIds": [
        "REQ-05",
        "REQ-06",
        "REQ-07"
      ],
      "screenIds": [],
      "decisionIds": [
        "D-06"
      ],
      "rubricCriteria": [
        "RC-01",
        "RC-02",
        "RC-03",
        "RC-04"
      ],
      "files": [
        {
          "path": "src/core/database/checkDatabaseIntegrity/checkDatabaseIntegrity.ts",
          "operation": "create"
        },
        {
          "path": "src/core/database/backupDatabase/backupDatabase.ts",
          "operation": "create"
        },
        {
          "path": "src/core/database/inspectDatabase/inspectDatabase.ts",
          "operation": "create"
        },
        {
          "path": "scripts/database/database.ts",
          "operation": "create"
        },
        {
          "path": "package.json",
          "operation": "modify"
        },
        {
          "path": "docs/local-database.md",
          "operation": "create"
        },
        {
          "path": "tests/databaseBackup.test.ts",
          "operation": "create"
        },
        {
          "path": "tests/databaseRuntime.test.ts",
          "operation": "create"
        }
      ],
      "complexity": "medium"
    }
  ],
  "rubrics": [
    {
      "id": "RUB-01",
      "title": "Local database infrastructure quality",
      "version": 1,
      "criteria": [
        {
          "id": "RC-01",
          "description": "Data safety",
          "expectation": "No code path deletes, truncates or recreates an existing database; migrations and transactions are atomic; backups are consistent and validated.",
          "weight": 3,
          "critical": true,
          "evidenceRequired": [
            "Passing migration failure, rollback and backup tests"
          ],
          "evaluationIds": [
            "E-01",
            "E-02"
          ],
          "requirementIds": [
            "REQ-03",
            "REQ-04",
            "REQ-06"
          ]
        },
        {
          "id": "RC-02",
          "description": "Privacy and isolation",
          "expectation": "The database lives in application data, never in a repository, with owner-only permissions; tests and Electron Preview use isolated databases; nothing is exposed to the renderer or sent externally.",
          "weight": 2,
          "critical": true,
          "evidenceRequired": [
            "Passing path, permission and repository boundary tests"
          ],
          "evaluationIds": [
            "E-01",
            "E-02"
          ],
          "requirementIds": [
            "REQ-01",
            "REQ-05"
          ]
        },
        {
          "id": "RC-03",
          "description": "Runtime compatibility",
          "expectation": "The same core code runs under the CLI Node and Electron's Node without native modules, and existing checks still pass.",
          "weight": 2,
          "critical": true,
          "evidenceRequired": [
            "Electron run-as-node script output and full check logs"
          ],
          "evaluationIds": [
            "E-03"
          ],
          "requirementIds": [
            "REQ-07"
          ]
        },
        {
          "id": "RC-04",
          "description": "Single implementation and conventions",
          "expectation": "One initialization path, one connection per process, reuse of existing user data and error conventions, CODING_PRACTICES followed, and no speculative domain tables.",
          "weight": 1,
          "critical": false,
          "evidenceRequired": [],
          "evaluationIds": [
            "E-02"
          ],
          "requirementIds": [
            "REQ-02",
            "REQ-03"
          ]
        }
      ]
    }
  ],
  "evaluations": [
    {
      "id": "E-01",
      "title": "Automated database tests and checks",
      "description": "Run the database tests, the full test suite, typecheck and lint.",
      "method": "automated_test",
      "requirements": [
        "REQ-01",
        "REQ-02",
        "REQ-03",
        "REQ-04",
        "REQ-05",
        "REQ-06"
      ],
      "rubricCriteria": [
        "RC-01",
        "RC-02"
      ],
      "taskIds": [
        "T-01",
        "T-02",
        "T-03"
      ],
      "expectedOutcome": "npm run test, npm run typecheck and npm run lint pass.",
      "evidenceRequired": [
        "Test, typecheck and lint logs under review/local-database/"
      ]
    },
    {
      "id": "E-02",
      "title": "Data safety and privacy review",
      "description": "Review the diff for destructive paths, transaction and migration atomicity, error redaction, permissions, repository boundaries and adherence to the decisions.",
      "method": "agent_review",
      "requirements": [
        "REQ-02",
        "REQ-03",
        "REQ-04",
        "REQ-05",
        "REQ-06"
      ],
      "rubricCriteria": [
        "RC-01",
        "RC-02",
        "RC-04"
      ],
      "taskIds": [
        "T-01",
        "T-02",
        "T-03"
      ],
      "expectedOutcome": "No destructive recovery, unbounded error data, renderer access or repository writes.",
      "evidenceRequired": [
        "Review notes under review/local-database/"
      ]
    },
    {
      "id": "E-03",
      "title": "Runtime compatibility",
      "description": "Run the database scripts under Electron's Node in run-as-node mode and the CLI Node, and build the application.",
      "method": "automated_test",
      "requirements": [
        "REQ-07"
      ],
      "rubricCriteria": [
        "RC-03"
      ],
      "taskIds": [
        "T-03"
      ],
      "expectedOutcome": "Both runtimes report a healthy database with FTS5 available, and npm run build succeeds.",
      "evidenceRequired": [
        "Runtime and build logs under review/local-database/"
      ]
    }
  ],
  "productionEvaluations": [],
  "decisions": [
    {
      "id": "D-01",
      "title": "Use the built-in node:sqlite driver",
      "context": "Agent Center runs database code in the CLI (system Node 26) and in project servers spawned with Electron's Node 24.22.3. Both expose node:sqlite with SQLite 3.54.1, FTS5 and the online backup API.",
      "decision": "Use node:sqlite (DatabaseSync) as the only SQLite driver.",
      "alternatives": [
        {
          "option": "better-sqlite3",
          "rationale": "Mature synchronous API with a backup helper.",
          "tradeoffs": "Native module that must be rebuilt for each Electron ABI and Node version and packaged per platform; two runtimes would need two builds."
        }
      ],
      "rationale": "No native dependency, identical behaviour in both runtimes, and every needed capability (WAL, backup, FTS5) is present.",
      "tradeoffs": [
        "node:sqlite is newer and prints an experimental warning on some Node versions.",
        "The API is synchronous, so writes must stay short and off the renderer."
      ],
      "status": "proposed",
      "affectedRequirementIds": [
        "REQ-02",
        "REQ-07"
      ],
      "affectedTaskIds": [
        "T-01"
      ]
    },
    {
      "id": "D-02",
      "title": "Defer Drizzle ORM and Drizzle Kit",
      "context": "Drizzle is preferred for type-safe access, but the stable drizzle-orm release has no node:sqlite driver; only 1.0 beta tags provide drizzle-orm/node-sqlite. This phase adds no domain tables.",
      "decision": "Do not add Drizzle now. Migrations are plain versioned SQL registered per owning feature. A future feature may adopt drizzle-orm/node-sqlite once stable, on the same connection, and register Drizzle Kit generated SQL through the same registry.",
      "alternatives": [
        {
          "option": "drizzle-orm 1.0 beta with node-sqlite",
          "rationale": "Type-safe queries and generated migrations now.",
          "tradeoffs": "Pins a foundation to a pre-release with no tables to type yet."
        },
        {
          "option": "drizzle-orm 0.45 sqlite-proxy over node:sqlite",
          "rationale": "Stable package.",
          "tradeoffs": "Async proxy adapter around a sync driver and a second migration system."
        }
      ],
      "rationale": "Avoids a pre-release dependency with no current consumer while keeping a clean adoption path.",
      "tradeoffs": [
        "Future features write SQL until Drizzle is adopted."
      ],
      "status": "proposed",
      "affectedRequirementIds": [
        "REQ-03"
      ],
      "affectedTaskIds": [
        "T-02"
      ]
    },
    {
      "id": "D-03",
      "title": "Store agent-center.sqlite in the user data folder",
      "context": "Desktop already isolates data through AGENT_CENTER_USER_DATA (Electron Preview) and Electron's default userData folder; the CLI and dev server must find the same database without Electron.",
      "decision": "Resolve <userData>/agent-center.sqlite through a shared core resolver that desktop also uses; AGENT_CENTER_DATABASE_PATH overrides the file for tests and tooling. Paths inside the active repository are refused.",
      "alternatives": [
        {
          "option": "~/.agent-center/agent-center.sqlite",
          "rationale": "Simple home-directory location used by provider accounts.",
          "tradeoffs": "Would ignore AGENT_CENTER_USER_DATA isolation, so Electron Preview would share the host database."
        },
        {
          "option": "Per-project .agent-center/ folder",
          "rationale": "Colocated with project state.",
          "tradeoffs": "Writes into repositories and prevents cross-project queries."
        }
      ],
      "rationale": "Reuses the existing isolation boundary and keeps one database per installation and profile.",
      "tradeoffs": [
        "npm run dev without AGENT_CENTER_USER_DATA shares the installed app's database, matching how it already shares userData."
      ],
      "status": "proposed",
      "affectedRequirementIds": [
        "REQ-01",
        "REQ-05"
      ],
      "affectedTaskIds": [
        "T-01"
      ]
    },
    {
      "id": "D-04",
      "title": "SQLite connection settings",
      "context": "Several local processes (one Vite server per open project, the CLI, scripts) may open the database at once, and SQLite allows one writer.",
      "decision": "journal_mode=WAL, foreign_keys=ON, busy_timeout=5000 ms, synchronous=NORMAL, one connection per process and path, BEGIN IMMEDIATE for write transactions, short transactions and batched writes.",
      "alternatives": [
        {
          "option": "synchronous=FULL",
          "rationale": "Durable even for the last commit on power loss.",
          "tradeoffs": "An fsync per commit; WAL with NORMAL is already corruption-safe and loses at most the last commits on power loss."
        },
        {
          "option": "DELETE journal mode",
          "rationale": "Single file.",
          "tradeoffs": "Readers block writers across processes."
        }
      ],
      "rationale": "WAL lets readers proceed during writes; IMMEDIATE avoids deadlocking upgrades from read to write; the busy timeout absorbs short contention.",
      "tradeoffs": [
        "WAL requires a local filesystem with shared memory; network filesystems are unsupported."
      ],
      "status": "proposed",
      "affectedRequirementIds": [
        "REQ-02",
        "REQ-04"
      ],
      "affectedTaskIds": [
        "T-01"
      ]
    },
    {
      "id": "D-05",
      "title": "Feature-owned versioned SQL migrations",
      "context": "Each future feature owns its schema, and several processes may start at once.",
      "decision": "A static registry lists schemas by owner with contiguous versions and SQL. Each pending migration runs in its own BEGIN IMMEDIATE transaction that rechecks the ledger, applies the SQL, and records owner, version, name, checksum and time. A changed checksum or a database newer than the code stops with an actionable error.",
      "alternatives": [
        {
          "option": "PRAGMA user_version",
          "rationale": "Built in.",
          "tradeoffs": "One global number cannot track independent feature schemas."
        }
      ],
      "rationale": "Deterministic, repeatable and safe under concurrency without a separate lock file.",
      "tradeoffs": [
        "Migrations cannot contain their own transaction statements."
      ],
      "status": "proposed",
      "affectedRequirementIds": [
        "REQ-03"
      ],
      "affectedTaskIds": [
        "T-02"
      ]
    },
    {
      "id": "D-06",
      "title": "Online backups and non-destructive recovery",
      "context": "Copying the main file while WAL holds committed pages produces an inconsistent backup.",
      "decision": "Back up with SQLite's online backup API (node:sqlite backup) to a temporary file, check its integrity, then rename it into place with owner-only permissions. Corruption is reported and never repaired by deleting or recreating; recovery is a documented manual restore.",
      "alternatives": [
        {
          "option": "VACUUM INTO",
          "rationale": "Compact consistent copy.",
          "tradeoffs": "Holds a read transaction for the whole copy and rewrites every page."
        }
      ],
      "rationale": "The backup API reads a consistent snapshot including WAL content and is available in both runtimes.",
      "tradeoffs": [
        "No user-facing backup schedule in this phase."
      ],
      "status": "proposed",
      "affectedRequirementIds": [
        "REQ-06"
      ],
      "affectedTaskIds": [
        "T-03"
      ]
    }
  ],
  "repositoryConstraints": [
    "All repository access stays server-side and within the configured root.",
    "No database files are written inside any project repository."
  ],
  "approval": {
    "requiredReviewers": [],
    "notes": "Review driver, location, settings, migration and backup decisions."
  },
  "metadata": {
    "owners": [],
    "tags": [
      "database",
      "infrastructure"
    ]
  }
})
