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
  ],
}
