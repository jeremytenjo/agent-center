import type { DatabaseSchema } from '../../database/databaseSchemas/databaseSchemas'

export const activityDatabaseSchema: DatabaseSchema = {
  owner: 'development-activity',
  description:
    'Project associations, development sessions, activity events and reconciliation checkpoints',
  migrations: [
    {
      version: 1,
      name: 'create development activity tables',
      sql: `
      CREATE TABLE activity_projects (
        id TEXT PRIMARY KEY,
        repository_root TEXT NOT NULL UNIQUE
      ) STRICT;
      CREATE TABLE activity_sessions (
        project_id TEXT NOT NULL REFERENCES activity_projects(id),
        id TEXT NOT NULL,
        started_at TEXT NOT NULL,
        identity_json TEXT NOT NULL,
        PRIMARY KEY (project_id, id)
      ) STRICT;
      CREATE TABLE activity_events (
        project_id TEXT NOT NULL REFERENCES activity_projects(id),
        id TEXT NOT NULL,
        session_id TEXT,
        feature_id TEXT,
        agent_id TEXT,
        event_type TEXT NOT NULL,
        occurred_at TEXT NOT NULL,
        source TEXT NOT NULL,
        source_id TEXT NOT NULL,
        origin TEXT NOT NULL CHECK (origin IN ('live', 'historical')),
        event_json TEXT NOT NULL,
        PRIMARY KEY (project_id, id),
        UNIQUE (project_id, source, source_id),
        FOREIGN KEY (project_id, session_id) REFERENCES activity_sessions(project_id, id)
      ) STRICT;
      CREATE INDEX activity_by_time ON activity_events(project_id, occurred_at, id);
      CREATE INDEX activity_by_feature ON activity_events(project_id, feature_id, occurred_at, id);
      CREATE INDEX activity_by_agent ON activity_events(project_id, agent_id, occurred_at, id);
      CREATE INDEX activity_by_session ON activity_events(project_id, session_id, occurred_at, id);
      CREATE INDEX activity_by_type ON activity_events(project_id, event_type, occurred_at, id);
      CREATE TABLE activity_checkpoints (
        project_id TEXT NOT NULL REFERENCES activity_projects(id),
        processor TEXT NOT NULL,
        source_key TEXT NOT NULL,
        cursor TEXT NOT NULL,
        PRIMARY KEY (project_id, processor, source_key)
      ) STRICT;
    `,
    },
    {
      version: 2,
      name: 'preserve project locations and conversation context',
      sql: `
      CREATE TABLE activity_locations (
        root TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES activity_projects(id),
        checkout_witness TEXT,
        git_witness TEXT,
        remote_hint TEXT
      ) STRICT;
      INSERT INTO activity_locations (root, project_id)
        SELECT repository_root, id FROM activity_projects;
      CREATE INDEX activity_location_checkout ON activity_locations(checkout_witness);
      CREATE INDEX activity_location_git ON activity_locations(git_witness);
      CREATE TABLE activity_location_history (
        root TEXT NOT NULL, checkout_witness TEXT NOT NULL, git_witness TEXT,
        project_id TEXT NOT NULL REFERENCES activity_projects(id),
        PRIMARY KEY (root, checkout_witness)
      ) STRICT;
      CREATE INDEX activity_location_history_checkout ON activity_location_history(checkout_witness);
      CREATE INDEX activity_location_history_git ON activity_location_history(git_witness);
      CREATE INDEX activity_location_project ON activity_locations(project_id);
      CREATE TABLE activity_messages (
        project_id TEXT NOT NULL,
        feature_scope TEXT NOT NULL,
        conversation_id TEXT NOT NULL,
        source TEXT NOT NULL,
        source_id TEXT NOT NULL,
        message_id TEXT NOT NULL,
        occurred_at TEXT NOT NULL,
        sort_at TEXT NOT NULL,
        ordinal INTEGER,
        role TEXT NOT NULL CHECK (role IN ('user', 'agent')),
        text TEXT NOT NULL,
        origin TEXT NOT NULL CHECK (origin IN ('live', 'historical')),
        session_id TEXT,
        PRIMARY KEY (project_id, source, source_id),
        FOREIGN KEY (project_id) REFERENCES activity_projects(id),
        FOREIGN KEY (project_id, session_id) REFERENCES activity_sessions(project_id, id)
      ) STRICT;
      CREATE INDEX activity_message_timeline ON activity_messages
        (project_id, feature_scope, conversation_id, sort_at, COALESCE(ordinal, -1), source_id);
      CREATE TABLE activity_coverage (
        project_id TEXT NOT NULL REFERENCES activity_projects(id),
        feature_scope TEXT NOT NULL,
        conversation_id TEXT NOT NULL,
        source_key TEXT,
        source_status TEXT NOT NULL CHECK (source_status IN ('unknown', 'available', 'truncated', 'missing')),
        reason TEXT,
        observed_start INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (project_id, feature_scope, conversation_id)
      ) STRICT;
      CREATE INDEX activity_coverage_source ON activity_coverage(project_id, source_key);
      INSERT OR IGNORE INTO activity_coverage
        (project_id, feature_scope, conversation_id, source_key, source_status, reason)
        SELECT project_id, COALESCE(feature_id, ''), json_extract(event_json, '$.conversationId'),
          CASE WHEN source = 'standalone-conversation' THEN
            '.agent-center/conversations/' || json_extract(event_json, '$.conversationId') || '.json' END, 'unknown', 'legacy-window'
        FROM activity_events
        WHERE source = 'standalone-conversation' AND json_type(event_json, '$.conversationId') = 'text';
      INSERT OR IGNORE INTO activity_coverage
        (project_id, feature_scope, conversation_id, source_status, reason)
        SELECT project_id, COALESCE(feature_id, ''), json_extract(event_json, '$.conversationId'), 'unknown', 'legacy-window'
        FROM activity_events WHERE json_type(event_json, '$.conversationId') = 'text';

      CREATE TABLE activity_conversation_deletions (
        project_id TEXT NOT NULL REFERENCES activity_projects(id),
        feature_scope TEXT NOT NULL,
        conversation_id TEXT NOT NULL,
        PRIMARY KEY (project_id, feature_scope, conversation_id)
      ) STRICT;
      CREATE INDEX activity_event_conversation ON activity_events
        (project_id, COALESCE(feature_id, ''), json_extract(event_json, '$.conversationId'));
      CREATE TABLE activity_reconcile_leases (
        project_id TEXT PRIMARY KEY REFERENCES activity_projects(id),
        owner TEXT NOT NULL,
        expires_at INTEGER NOT NULL
      ) STRICT;
      `,
    },
    {
      version: 3,
      name: 'index Git activity and correlation evidence',
      sql: `
      CREATE TABLE activity_git_commits (
        project_id TEXT NOT NULL REFERENCES activity_projects(id),
        repository_id TEXT NOT NULL, oid TEXT NOT NULL,
        authored_at TEXT NOT NULL, committed_at TEXT NOT NULL,
        subject TEXT NOT NULL, message TEXT NOT NULL,
        parents_json TEXT NOT NULL, paths_json TEXT NOT NULL, session_tokens TEXT NOT NULL,
        classification TEXT NOT NULL, complete INTEGER NOT NULL,
        PRIMARY KEY (project_id, repository_id, oid)
      ) STRICT;
      CREATE INDEX activity_git_commit_time ON activity_git_commits(project_id, committed_at, repository_id, oid);
      CREATE INDEX activity_git_commit_trailers ON activity_git_commits(project_id, repository_id)
        WHERE session_tokens <> '[]';
      CREATE TABLE activity_git_events (
        project_id TEXT NOT NULL REFERENCES activity_projects(id),
        repository_id TEXT NOT NULL, id TEXT NOT NULL,
        occurred_at TEXT NOT NULL, kind TEXT NOT NULL, source TEXT NOT NULL,
        ref TEXT, checkout_id TEXT, oid TEXT, previous_oid TEXT,
        evidence_json TEXT NOT NULL,
        PRIMARY KEY (project_id, repository_id, id)
      ) STRICT;
      CREATE INDEX activity_git_event_time ON activity_git_events(project_id, occurred_at, id);
      CREATE INDEX activity_git_event_ref ON activity_git_events(project_id, repository_id, ref, occurred_at);
      CREATE INDEX activity_git_event_revision ON activity_git_events(project_id, repository_id, oid, occurred_at);
      CREATE TABLE activity_git_feature_evidence (
        project_id TEXT NOT NULL REFERENCES activity_projects(id),
        id TEXT NOT NULL, feature_id TEXT NOT NULL, kind TEXT NOT NULL,
        occurred_at TEXT NOT NULL, oid TEXT, source_ref TEXT NOT NULL,
        evidence_json TEXT NOT NULL,
        PRIMARY KEY (project_id, id)
      ) STRICT;
      CREATE INDEX activity_git_feature_by_time ON activity_git_feature_evidence(project_id, feature_id, occurred_at);
      CREATE INDEX activity_git_feature_by_revision ON activity_git_feature_evidence(project_id, oid, kind);
      CREATE TABLE activity_git_links (
        project_id TEXT NOT NULL, repository_id TEXT NOT NULL, oid TEXT NOT NULL,
        session_id TEXT NOT NULL, decision TEXT, decided_at TEXT,
        confidence TEXT, evidence_json TEXT NOT NULL,
        PRIMARY KEY (project_id, repository_id, oid, session_id),
        FOREIGN KEY (project_id, session_id) REFERENCES activity_sessions(project_id, id),
        FOREIGN KEY (project_id, repository_id, oid) REFERENCES activity_git_commits(project_id, repository_id, oid)
      ) STRICT;
      CREATE INDEX activity_git_link_session ON activity_git_links(project_id, session_id, oid);
      CREATE INDEX activity_git_link_suggestions ON activity_git_links(project_id, decision, confidence);
      CREATE INDEX activity_git_session_conversation ON activity_sessions
        (project_id, json_extract(identity_json, '$.conversationId'), COALESCE(json_extract(identity_json, '$.featureId'), ''));
      CREATE INDEX activity_git_session_native ON activity_sessions
        (project_id, json_extract(identity_json, '$.harness'), json_extract(identity_json, '$.nativeSessionId'));
      CREATE INDEX activity_git_session_workspace ON activity_sessions
        (project_id, json_extract(identity_json, '$.workspaceId'), started_at);
      `,
    },
    {
      version: 4,
      name: 'upgrade legacy activity message ordering',
      legacyPrerequisite: {
        version: 2,
        checksum: '415ca1f7bfbd1c6479ef92a4ddf07d7dfbc403860123954ad0780f7bd1a48502',
        sql: `
      ALTER TABLE activity_messages ADD COLUMN sort_at TEXT NOT NULL DEFAULT '';
      UPDATE activity_messages
        SET sort_at = COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ', occurred_at), occurred_at);
        `,
      },
      sql: `
      DROP INDEX activity_message_timeline;
      CREATE INDEX activity_message_timeline ON activity_messages
        (project_id, feature_scope, conversation_id, sort_at, COALESCE(ordinal, -1), source_id);
      `,
    },
    {
      version: 5,
      name: 'complete legacy project location history',
      sql: `
      CREATE TABLE IF NOT EXISTS activity_location_history (
        root TEXT NOT NULL, checkout_witness TEXT NOT NULL, git_witness TEXT,
        project_id TEXT NOT NULL REFERENCES activity_projects(id),
        PRIMARY KEY (root, checkout_witness)
      ) STRICT;
      CREATE INDEX IF NOT EXISTS activity_location_history_checkout ON activity_location_history(checkout_witness);
      CREATE INDEX IF NOT EXISTS activity_location_history_git ON activity_location_history(git_witness);
      CREATE INDEX IF NOT EXISTS activity_location_project ON activity_locations(project_id);
      `,
    },
    {
      version: 6,
      name: 'conversation titles',
      sql: `
      ALTER TABLE activity_coverage ADD COLUMN title TEXT;
      `,
    },
    {
      version: 7,
      name: 'feature agent type id',
      sql: `
      UPDATE activity_sessions
      SET identity_json = json_set(identity_json, '$.agentTypeId', 'feature-agent')
      WHERE json_extract(identity_json, '$.agentTypeId') = 'agent-center';
      `,
    },
  ],
}
