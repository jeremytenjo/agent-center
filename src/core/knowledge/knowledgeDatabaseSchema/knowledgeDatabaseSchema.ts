import type { DatabaseSchema } from '../../database/databaseSchemas/databaseSchemas'

export const knowledgeDatabaseSchema: DatabaseSchema = {
  owner: 'development-knowledge',
  description:
    'Private development knowledge, extraction checkpoints and repository snapshot index',
  migrations: [
    {
      version: 1,
      name: 'create development knowledge tables',
      sql: `
      CREATE TABLE knowledge_contexts (
        project_id TEXT NOT NULL REFERENCES activity_projects(id),
        id TEXT NOT NULL,
        title TEXT NOT NULL,
        feature_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (project_id, id)
      ) STRICT;
      CREATE UNIQUE INDEX knowledge_feature_context ON knowledge_contexts(project_id, feature_id)
        WHERE id = 'feature:' || feature_id;
      CREATE INDEX knowledge_context_by_feature ON knowledge_contexts(project_id, feature_id, updated_at);
      CREATE TABLE knowledge_context_history (
        sequence INTEGER PRIMARY KEY,
        project_id TEXT NOT NULL,
        context_id TEXT NOT NULL,
        feature_id TEXT,
        occurred_at TEXT NOT NULL,
        FOREIGN KEY (project_id, context_id) REFERENCES knowledge_contexts(project_id, id)
      ) STRICT;
      CREATE INDEX knowledge_history_context ON knowledge_context_history(project_id, context_id, sequence);
      CREATE TABLE knowledge_conversations (
        project_id TEXT NOT NULL,
        context_id TEXT NOT NULL,
        conversation_id TEXT NOT NULL,
        feature_scope TEXT NOT NULL,
        PRIMARY KEY (project_id, context_id, conversation_id, feature_scope),
        FOREIGN KEY (project_id, context_id) REFERENCES knowledge_contexts(project_id, id)
      ) STRICT;
      CREATE INDEX knowledge_conversation_context ON knowledge_conversations(project_id, conversation_id, feature_scope);
      CREATE TABLE knowledge_revisions (
        project_id TEXT NOT NULL,
        context_id TEXT NOT NULL,
        repository_id TEXT NOT NULL,
        revision TEXT NOT NULL,
        PRIMARY KEY (project_id, context_id, repository_id, revision),
        FOREIGN KEY (project_id, context_id) REFERENCES knowledge_contexts(project_id, id),
        FOREIGN KEY (project_id, repository_id, revision) REFERENCES activity_git_commits(project_id, repository_id, oid)
      ) STRICT;
      CREATE TABLE knowledge_records (
        row_key INTEGER PRIMARY KEY AUTOINCREMENT,
        revision INTEGER NOT NULL DEFAULT 1,
        project_id TEXT NOT NULL,
        context_id TEXT NOT NULL,
        id TEXT NOT NULL,
        type TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        confidence TEXT NOT NULL,
        provenance TEXT NOT NULL,
        status TEXT NOT NULL,
        superseded_by TEXT,
        processing_json TEXT NOT NULL,
        occurred_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (project_id, context_id, id),
        FOREIGN KEY (project_id, context_id) REFERENCES knowledge_contexts(project_id, id)
      ) STRICT;
      CREATE INDEX knowledge_project_time ON knowledge_records(project_id, COALESCE(occurred_at, created_at) DESC, id);
      CREATE INDEX knowledge_context_time ON knowledge_records(project_id, context_id, COALESCE(occurred_at, created_at) DESC, id);
      CREATE INDEX knowledge_type_time ON knowledge_records(project_id, type, COALESCE(occurred_at, created_at) DESC, id);
      CREATE INDEX knowledge_confidence_time ON knowledge_records(project_id, confidence, COALESCE(occurred_at, created_at) DESC, id);
      CREATE VIRTUAL TABLE knowledge_fts USING fts5(title, description, content='knowledge_records', content_rowid='row_key');
      INSERT INTO knowledge_fts(knowledge_fts, rank) VALUES ('secure-delete', 1);
      CREATE TRIGGER knowledge_index_insert AFTER INSERT ON knowledge_records
      BEGIN
        INSERT INTO knowledge_fts(rowid, title, description) VALUES (NEW.row_key, NEW.title, NEW.description);
      END;
      CREATE TRIGGER knowledge_index_delete AFTER DELETE ON knowledge_records
      BEGIN
        INSERT INTO knowledge_fts(knowledge_fts, rowid, title, description) VALUES ('delete', OLD.row_key, OLD.title, OLD.description);
      END;
      CREATE TRIGGER knowledge_index_update AFTER UPDATE OF title, description ON knowledge_records
      WHEN OLD.title IS NOT NEW.title OR OLD.description IS NOT NEW.description
      BEGIN
        INSERT INTO knowledge_fts(knowledge_fts, rowid, title, description) VALUES ('delete', OLD.row_key, OLD.title, OLD.description);
        INSERT INTO knowledge_fts(rowid, title, description) VALUES (NEW.row_key, NEW.title, NEW.description);
      END;
      CREATE TABLE knowledge_sources (
        record_key INTEGER NOT NULL REFERENCES knowledge_records(row_key) ON DELETE CASCADE,
        source_key TEXT NOT NULL,
        kind TEXT NOT NULL,
        reference TEXT NOT NULL,
        conversation_id TEXT,
        feature_scope TEXT,
        revision TEXT,
        completeness TEXT NOT NULL,
        source_json TEXT NOT NULL,
        PRIMARY KEY (record_key, source_key)
      ) STRICT;
      CREATE INDEX knowledge_source_conversation ON knowledge_sources(conversation_id, feature_scope, record_key);
      CREATE INDEX knowledge_source_revision ON knowledge_sources(revision, record_key);
      CREATE INDEX knowledge_source_reference ON knowledge_sources(reference, record_key);
      CREATE INDEX knowledge_source_completeness ON knowledge_sources(completeness, record_key);
      CREATE TABLE knowledge_private_inputs (
        record_key INTEGER NOT NULL REFERENCES knowledge_records(row_key) ON DELETE CASCADE,
        conversation_id TEXT NOT NULL,
        feature_scope TEXT NOT NULL,
        PRIMARY KEY (record_key, conversation_id, feature_scope)
      ) STRICT;
      CREATE INDEX knowledge_private_input_conversation ON knowledge_private_inputs(conversation_id, feature_scope, record_key);
      CREATE TABLE knowledge_consolidation_inputs (
        record_key INTEGER NOT NULL REFERENCES knowledge_records(row_key) ON DELETE CASCADE,
        input_key INTEGER NOT NULL REFERENCES knowledge_records(row_key) ON DELETE CASCADE,
        PRIMARY KEY (record_key, input_key)
      ) STRICT;
      CREATE INDEX knowledge_consolidation_by_input ON knowledge_consolidation_inputs(input_key, record_key);
      CREATE TRIGGER knowledge_input_removed BEFORE DELETE ON knowledge_records
      BEGIN
        DELETE FROM knowledge_records WHERE row_key IN (
          SELECT record_key FROM knowledge_consolidation_inputs WHERE input_key = OLD.row_key
        );
      END;
      CREATE TRIGGER knowledge_input_updated AFTER UPDATE OF revision ON knowledge_records
      WHEN OLD.revision <> NEW.revision
      BEGIN
        DELETE FROM knowledge_records WHERE row_key IN (
          SELECT record_key FROM knowledge_consolidation_inputs WHERE input_key = NEW.row_key
        );
      END;
      CREATE TABLE knowledge_checkpoints (
        project_id TEXT NOT NULL,
        context_id TEXT NOT NULL,
        source TEXT NOT NULL,
        source_id TEXT NOT NULL,
        fingerprint TEXT NOT NULL,
        PRIMARY KEY (project_id, context_id, source, source_id),
        FOREIGN KEY (project_id, context_id) REFERENCES knowledge_contexts(project_id, id)
      ) STRICT;
      CREATE TABLE knowledge_jobs (
        project_id TEXT NOT NULL,
        context_id TEXT NOT NULL,
        operation TEXT NOT NULL,
        status TEXT NOT NULL,
        lease TEXT,
        lease_until INTEGER NOT NULL DEFAULT 0,
        fingerprint TEXT,
        attempts INTEGER NOT NULL DEFAULT 0,
        metrics_json TEXT,
        PRIMARY KEY (project_id, context_id, operation),
        FOREIGN KEY (project_id, context_id) REFERENCES knowledge_contexts(project_id, id)
      ) STRICT;
      CREATE TABLE knowledge_snapshots (
        project_id TEXT NOT NULL REFERENCES activity_projects(id),
        path TEXT NOT NULL,
        context_id TEXT NOT NULL,
        feature_id TEXT,
        digest TEXT NOT NULL,
        published_at TEXT NOT NULL,
        PRIMARY KEY (project_id, path)
      ) STRICT;
      CREATE INDEX knowledge_snapshot_context ON knowledge_snapshots(project_id, context_id);
      CREATE TRIGGER knowledge_conversation_deleted AFTER INSERT ON activity_conversation_deletions
      BEGIN
        UPDATE knowledge_jobs SET status = 'pending', lease = NULL, lease_until = 0, fingerprint = NULL
          WHERE project_id = NEW.project_id AND context_id IN (
            SELECT context_id FROM knowledge_conversations WHERE project_id = NEW.project_id
              AND conversation_id = NEW.conversation_id
              AND (feature_scope = NEW.feature_scope OR NEW.conversation_id LIKE 'external:%')
          );
        DELETE FROM knowledge_records WHERE project_id = NEW.project_id AND row_key IN (
          SELECT record_key FROM knowledge_sources WHERE conversation_id = NEW.conversation_id
            AND (feature_scope = NEW.feature_scope OR NEW.conversation_id LIKE 'external:%')
          UNION
          SELECT record_key FROM knowledge_private_inputs WHERE conversation_id = NEW.conversation_id
            AND (feature_scope = NEW.feature_scope OR NEW.conversation_id LIKE 'external:%')
        );
        DELETE FROM knowledge_checkpoints WHERE project_id = NEW.project_id
          AND EXISTS (SELECT 1 FROM activity_messages AS message
            WHERE message.project_id = NEW.project_id AND message.conversation_id = NEW.conversation_id
              AND (message.feature_scope = NEW.feature_scope OR NEW.conversation_id LIKE 'external:%')
              AND message.source = knowledge_checkpoints.source
              AND message.source_id = knowledge_checkpoints.source_id);
        DELETE FROM knowledge_conversations WHERE project_id = NEW.project_id
          AND conversation_id = NEW.conversation_id
          AND (feature_scope = NEW.feature_scope OR NEW.conversation_id LIKE 'external:%');
      END;
    `,
    },
    {
      version: 2,
      name: 'retain private knowledge operation measurements',
      sql: `
        CREATE TABLE knowledge_runs (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          context_id TEXT NOT NULL,
          operation TEXT NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('running', 'complete', 'failed', 'invalidated')),
          started_at TEXT NOT NULL,
          finished_at TEXT,
          instruction_version INTEGER NOT NULL,
          metrics_json TEXT,
          FOREIGN KEY (project_id, context_id) REFERENCES knowledge_contexts(project_id, id) ON DELETE CASCADE
        ) STRICT;
        CREATE INDEX knowledge_runs_context ON knowledge_runs(project_id, context_id, started_at DESC);
      `,
    },
  ],
}
