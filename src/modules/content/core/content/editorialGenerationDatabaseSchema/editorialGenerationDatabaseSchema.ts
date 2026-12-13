import type { DatabaseSchema } from '../../../../../core/database/databaseSchemas/databaseSchemas'

export const editorialGenerationDatabaseSchema: DatabaseSchema = {
  owner: 'editorial-generation',
  description: 'Private generation, editorial recovery, and opportunity processing state',
  migrations: [
    {
      version: 1,
      name: 'content generation operations',
      sql: `
      CREATE TABLE content_opportunity_queue (
        project_id TEXT NOT NULL REFERENCES activity_projects(id) ON DELETE CASCADE,
        context_key TEXT NOT NULL,
        PRIMARY KEY (project_id, context_key)
      ) STRICT;
      CREATE TABLE content_opportunities (
        project_id TEXT NOT NULL REFERENCES activity_projects(id) ON DELETE CASCADE,
        id TEXT NOT NULL, context_key TEXT NOT NULL, feature_id TEXT,
        fingerprint TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'suggested',
        priority INTEGER NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
        data TEXT NOT NULL,
        PRIMARY KEY (project_id, id), UNIQUE (project_id, context_key)
      ) STRICT;
      CREATE INDEX content_opportunity_status ON content_opportunities(project_id, status, priority DESC, updated_at DESC);
      CREATE TABLE content_generation_runs (
        project_id TEXT NOT NULL REFERENCES activity_projects(id) ON DELETE CASCADE,
        id TEXT NOT NULL, job_key TEXT NOT NULL, state TEXT NOT NULL,
        started_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
        inputs TEXT NOT NULL, result TEXT, metrics TEXT, content_id TEXT, edit_json TEXT,
        PRIMARY KEY (project_id, id)
      ) STRICT;
      CREATE INDEX content_generation_recent ON content_generation_runs(project_id, updated_at DESC);
      CREATE UNIQUE INDEX content_generation_active ON content_generation_runs(project_id, job_key)
        WHERE state IN ('running', 'saving');
      CREATE TABLE content_generation_reviews (
        project_id TEXT NOT NULL, generation_id TEXT NOT NULL, job_key TEXT NOT NULL,
        started_at INTEGER NOT NULL, review_json TEXT,
        PRIMARY KEY (project_id, generation_id, job_key),
        FOREIGN KEY (project_id, generation_id) REFERENCES content_generation_runs(project_id, id) ON DELETE CASCADE
      ) STRICT;
      CREATE TRIGGER content_generation_invalidated AFTER UPDATE OF state ON content_generation_runs
      WHEN NEW.state = 'invalidated'
      BEGIN
        DELETE FROM content_generation_reviews
        WHERE project_id = NEW.project_id AND generation_id = NEW.id;
      END;
      CREATE TABLE content_draft_recovery (
        project_id TEXT NOT NULL REFERENCES activity_projects(id) ON DELETE CASCADE,
        checkout TEXT NOT NULL, content_id TEXT NOT NULL, token TEXT NOT NULL,
        data TEXT NOT NULL, updated_at INTEGER NOT NULL,
        PRIMARY KEY (project_id, checkout, content_id)
      ) STRICT;
      CREATE TABLE content_generation_policies (
        project_id TEXT PRIMARY KEY REFERENCES activity_projects(id) ON DELETE CASCADE,
        config TEXT NOT NULL, approved_at INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE content_changelog_jobs (
        project_id TEXT NOT NULL REFERENCES activity_projects(id) ON DELETE CASCADE,
        fingerprint TEXT NOT NULL, revision TEXT NOT NULL, review TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0, retry_after INTEGER NOT NULL DEFAULT 0,
        completed INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (project_id, fingerprint)
      ) STRICT;
      INSERT INTO content_opportunity_queue SELECT project_id, id FROM knowledge_contexts;
      INSERT OR IGNORE INTO content_opportunity_queue
        SELECT project_id, 'feature:' || feature_id FROM activity_git_feature_evidence
        WHERE kind IN ('task-verified', 'merged', 'feature-archived');
      INSERT OR IGNORE INTO content_opportunity_queue
        SELECT project_id, 'git:' || substr(committed_at, 1, 7) FROM activity_git_commits
        WHERE classification IN ('implementation', 'mixed') AND committed_at >= date('now', '-90 days');
      CREATE TRIGGER content_git_insert AFTER INSERT ON activity_git_commits
      WHEN NEW.classification IN ('implementation', 'mixed') AND NEW.committed_at >= date('now', '-90 days')
      BEGIN
        INSERT INTO content_opportunity_queue VALUES (NEW.project_id, 'git:' || substr(NEW.committed_at, 1, 7)) ON CONFLICT DO NOTHING;
      END;
      CREATE TRIGGER content_git_update AFTER UPDATE OF classification, complete, paths_json ON activity_git_commits
      WHEN OLD.classification <> NEW.classification OR OLD.complete <> NEW.complete OR OLD.paths_json <> NEW.paths_json
      BEGIN
        INSERT INTO content_opportunity_queue VALUES (NEW.project_id, 'git:' || substr(NEW.committed_at, 1, 7)) ON CONFLICT DO NOTHING;
      END;
      CREATE TRIGGER content_milestone_insert AFTER INSERT ON activity_git_feature_evidence
      WHEN NEW.kind IN ('task-verified', 'merged', 'feature-archived')
      BEGIN
        INSERT INTO content_opportunity_queue VALUES (NEW.project_id, 'feature:' || NEW.feature_id) ON CONFLICT DO NOTHING;
      END;
      CREATE TRIGGER content_milestone_delete AFTER DELETE ON activity_git_feature_evidence
      WHEN OLD.kind IN ('task-verified', 'merged', 'feature-archived')
      BEGIN
        INSERT INTO content_opportunity_queue VALUES (OLD.project_id, 'feature:' || OLD.feature_id) ON CONFLICT DO NOTHING;
      END;
      CREATE TRIGGER content_knowledge_insert AFTER INSERT ON knowledge_records
      BEGIN
        INSERT INTO content_opportunity_queue VALUES (NEW.project_id, NEW.context_id) ON CONFLICT DO NOTHING;
      END;
      CREATE TRIGGER content_knowledge_update AFTER UPDATE OF revision ON knowledge_records
      WHEN OLD.revision <> NEW.revision
      BEGIN
        INSERT INTO content_opportunity_queue VALUES (NEW.project_id, NEW.context_id) ON CONFLICT DO NOTHING;
        UPDATE content_generation_runs SET state = 'invalidated', result = NULL, inputs = '{}', edit_json = NULL
        WHERE project_id = OLD.project_id AND state IN ('running', 'draft', 'saving')
          AND EXISTS (SELECT 1 FROM json_each(inputs, '$.records') WHERE value = OLD.id);
      END;
      CREATE TRIGGER content_knowledge_delete AFTER DELETE ON knowledge_records
      BEGIN
        UPDATE content_opportunities SET fingerprint = '', data = '{}'
          WHERE project_id = OLD.project_id AND context_key = OLD.context_id;
        INSERT INTO content_opportunity_queue VALUES (OLD.project_id, OLD.context_id) ON CONFLICT DO NOTHING;
        UPDATE content_generation_runs SET state = 'invalidated', result = NULL, inputs = '{}', edit_json = NULL
        WHERE project_id = OLD.project_id
          AND EXISTS (SELECT 1 FROM json_each(inputs, '$.records') WHERE value = OLD.id);
      END;
      CREATE TRIGGER content_source_deleted AFTER INSERT ON activity_conversation_deletions
      BEGIN
        UPDATE content_generation_runs SET state = 'invalidated', result = NULL, inputs = '{}', edit_json = NULL
        WHERE project_id = NEW.project_id AND EXISTS (
          SELECT 1 FROM json_each(inputs, '$.conversations') source
          WHERE json_extract(source.value, '$.id') = NEW.conversation_id
            AND (COALESCE(json_extract(source.value, '$.featureId'), '') = NEW.feature_scope
              OR NEW.conversation_id LIKE 'external:%')
        );
      END;
      `,
    },
    {
      version: 2,
      name: 'adopt legacy editorial generation data',
      sql: `
      CREATE TABLE IF NOT EXISTS legacy_content_opportunity_queue AS
        SELECT project_id, context_key FROM content_opportunity_queue WHERE 0;
      CREATE TABLE IF NOT EXISTS legacy_content_opportunities AS
        SELECT project_id, id, context_key, feature_id, fingerprint, status, priority,
          created_at, updated_at, data FROM content_opportunities WHERE 0;
      CREATE TABLE IF NOT EXISTS legacy_content_generation_runs AS
        SELECT project_id, id, job_key, state, started_at, updated_at, inputs, result,
          metrics, content_id FROM content_generation_runs WHERE 0;
      CREATE TABLE IF NOT EXISTS legacy_content_draft_recovery AS
        SELECT project_id, checkout, content_id, token, data, updated_at FROM content_draft_recovery WHERE 0;

      INSERT OR IGNORE INTO content_opportunity_queue (project_id, context_key)
        SELECT project_id, context_key FROM legacy_content_opportunity_queue;
      INSERT INTO content_opportunities
        (project_id, id, context_key, feature_id, fingerprint, status, priority, created_at, updated_at, data)
        SELECT project_id, id, context_key, feature_id, fingerprint, status, priority,
          created_at, updated_at, data FROM legacy_content_opportunities;
      INSERT INTO content_generation_runs
        (project_id, id, job_key, state, started_at, updated_at, inputs, result, metrics, content_id)
        SELECT project_id, id, job_key, state, started_at, updated_at, inputs, result,
          metrics, content_id FROM legacy_content_generation_runs;
      INSERT INTO content_draft_recovery (project_id, checkout, content_id, token, data, updated_at)
        SELECT project_id, checkout, content_id, token, data, updated_at FROM legacy_content_draft_recovery;

      DROP TABLE legacy_content_opportunity_queue;
      DROP TABLE legacy_content_opportunities;
      DROP TABLE legacy_content_generation_runs;
      DROP TABLE legacy_content_draft_recovery;
      `,
    },
    {
      version: 3,
      name: 'conversation opportunities',
      sql: `
      INSERT OR IGNORE INTO content_opportunity_queue
        SELECT DISTINCT project_id, 'conversation:' || feature_scope || ':' || conversation_id
        FROM activity_messages WHERE sort_at >= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-30 days');
      CREATE TRIGGER content_conversation_message_insert AFTER INSERT ON activity_messages
      WHEN NEW.sort_at >= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-30 days')
      BEGIN
        INSERT INTO content_opportunity_queue
          VALUES (NEW.project_id, 'conversation:' || NEW.feature_scope || ':' || NEW.conversation_id)
          ON CONFLICT DO NOTHING;
      END;
      CREATE TRIGGER content_conversation_message_delete AFTER DELETE ON activity_messages
      BEGIN
        INSERT INTO content_opportunity_queue
          VALUES (OLD.project_id, 'conversation:' || OLD.feature_scope || ':' || OLD.conversation_id)
          ON CONFLICT DO NOTHING;
      END;
      CREATE TRIGGER content_conversation_title AFTER UPDATE OF title ON activity_coverage
      WHEN OLD.title IS NOT NEW.title
      BEGIN
        INSERT INTO content_opportunity_queue
          VALUES (NEW.project_id, 'conversation:' || NEW.feature_scope || ':' || NEW.conversation_id)
          ON CONFLICT DO NOTHING;
      END;
      `,
    },
    {
      version: 4,
      name: 'remove changelog generation',
      sql: `
      DROP TABLE content_changelog_jobs;
      DROP TABLE content_generation_policies;
      `,
    },
  ],
}
