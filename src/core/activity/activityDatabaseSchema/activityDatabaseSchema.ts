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
  ],
}
