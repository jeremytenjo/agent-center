import type { DatabaseSchema } from '../../database/databaseSchemas/databaseSchemas'

export const contentDatabaseSchema: DatabaseSchema = {
  owner: 'content-management',
  description: 'Rebuildable repository content catalog',
  migrations: [
    {
      version: 1,
      name: 'content-catalog',
      sql: `
      CREATE TABLE content_entries (
        project_id TEXT NOT NULL REFERENCES activity_projects(id) ON DELETE CASCADE,
        checkout TEXT NOT NULL,
        path TEXT NOT NULL,
        feature_id TEXT,
        category TEXT NOT NULL,
        stamp TEXT NOT NULL,
        content_id TEXT,
        fingerprint TEXT,
        title TEXT,
        description TEXT,
        content_type TEXT,
        status TEXT,
        created_at TEXT,
        updated_at TEXT,
        diagnostics TEXT NOT NULL,
        media TEXT NOT NULL,
        PRIMARY KEY (project_id, checkout, path)
      );
      CREATE INDEX content_identity ON content_entries(project_id, checkout, content_id);
      CREATE INDEX content_project_feature ON content_entries(project_id, checkout, feature_id, updated_at);
      CREATE INDEX content_editorial ON content_entries(content_type, status, updated_at);
      CREATE INDEX content_date ON content_entries(updated_at, project_id, path);
      CREATE TABLE content_facets (
        project_id TEXT NOT NULL,
        checkout TEXT NOT NULL,
        path TEXT NOT NULL,
        kind TEXT NOT NULL,
        value TEXT NOT NULL,
        PRIMARY KEY (project_id, checkout, path, kind, value),
        FOREIGN KEY (project_id, checkout, path) REFERENCES content_entries ON DELETE CASCADE
      );
      CREATE INDEX content_facet_lookup ON content_facets(kind, value, project_id, checkout, path);
    `,
    },
    {
      version: 2,
      name: 'index-writing-references',
      sql: `
        ALTER TABLE content_entries ADD COLUMN writing_references TEXT NOT NULL DEFAULT '{}';
        UPDATE content_entries SET stamp = '';
      `,
    },
  ],
}
