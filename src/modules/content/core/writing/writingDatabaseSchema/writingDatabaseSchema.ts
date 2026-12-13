import type { DatabaseSchema } from '../../../../../core/database/databaseSchemas/databaseSchemas'

export const writingDatabaseSchema: DatabaseSchema = {
  owner: 'writing-profiles',
  description:
    'Private writing profiles, example revisions, editorial records and content strategies',
  migrations: [
    {
      version: 1,
      name: 'create-writing-library',
      sql: `
      CREATE TABLE writing_profiles (
        id TEXT PRIMARY KEY,
        project_id TEXT REFERENCES activity_projects(id),
        name TEXT NOT NULL,
        config TEXT NOT NULL,
        is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
        archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
        active_version INTEGER,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        CHECK (is_default = 0 OR (project_id IS NULL AND archived = 0)),
        FOREIGN KEY (id, active_version) REFERENCES writing_profile_versions(profile_id, version)
          DEFERRABLE INITIALLY DEFERRED
      );
      CREATE UNIQUE INDEX writing_one_default ON writing_profiles(is_default) WHERE is_default = 1;
      CREATE INDEX writing_profiles_scope ON writing_profiles(project_id, archived, name, id);

      CREATE TABLE writing_profile_versions (
        profile_id TEXT NOT NULL REFERENCES writing_profiles(id) ON DELETE CASCADE,
        version INTEGER NOT NULL CHECK (version > 0),
        config TEXT NOT NULL,
        preferences TEXT NOT NULL,
        brand_digest TEXT,
        created_at TEXT NOT NULL,
        PRIMARY KEY (profile_id, version)
      ) WITHOUT ROWID;

      CREATE TABLE writing_examples (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL REFERENCES writing_profiles(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL,
        UNIQUE (profile_id, id)
      );
      CREATE TABLE writing_example_text (
        example_id TEXT NOT NULL REFERENCES writing_examples(id) ON DELETE CASCADE,
        digest TEXT NOT NULL,
        body TEXT NOT NULL,
        PRIMARY KEY (example_id, digest)
      ) WITHOUT ROWID;
      CREATE TABLE writing_example_revisions (
        profile_id TEXT NOT NULL,
        example_id TEXT NOT NULL,
        from_version INTEGER NOT NULL,
        until_version INTEGER,
        updated_at TEXT NOT NULL,
        format TEXT NOT NULL,
        platform TEXT,
        metadata TEXT NOT NULL,
        text_digest TEXT NOT NULL,
        PRIMARY KEY (example_id, from_version),
        CHECK (until_version IS NULL OR until_version > from_version),
        FOREIGN KEY (profile_id, example_id) REFERENCES writing_examples(profile_id, id) ON DELETE CASCADE,
        FOREIGN KEY (profile_id, from_version) REFERENCES writing_profile_versions(profile_id, version),
        FOREIGN KEY (profile_id, until_version) REFERENCES writing_profile_versions(profile_id, version),
        FOREIGN KEY (example_id, text_digest) REFERENCES writing_example_text(example_id, digest) ON DELETE CASCADE
      ) WITHOUT ROWID;
      CREATE UNIQUE INDEX writing_examples_current ON writing_example_revisions(example_id) WHERE until_version IS NULL;
      CREATE INDEX writing_examples_selection ON writing_example_revisions(profile_id, format, from_version, until_version);
      CREATE INDEX writing_examples_platform ON writing_example_revisions(profile_id, platform, from_version, until_version)
        WHERE platform IS NOT NULL;
      CREATE TABLE writing_example_facets (
        profile_id TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('quality', 'audience')),
        label TEXT NOT NULL,
        example_id TEXT NOT NULL,
        from_version INTEGER NOT NULL,
        PRIMARY KEY (profile_id, kind, label, example_id, from_version),
        FOREIGN KEY (example_id, from_version) REFERENCES writing_example_revisions(example_id, from_version) ON DELETE CASCADE
      ) WITHOUT ROWID;
      CREATE INDEX writing_facets_revision ON writing_example_facets(example_id, from_version);
      CREATE TABLE writing_deleted_ids (
        id TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('profile', 'example')),
        PRIMARY KEY (kind, id)
      ) WITHOUT ROWID;

      CREATE TABLE writing_preferences (
        id TEXT PRIMARY KEY,
        project_id TEXT REFERENCES activity_projects(id),
        config TEXT NOT NULL,
        archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX writing_preferences_scope ON writing_preferences(project_id, archived, id);
      CREATE TABLE writing_preference_assignments (
        profile_id TEXT NOT NULL REFERENCES writing_profiles(id) ON DELETE CASCADE,
        preference_id TEXT NOT NULL REFERENCES writing_preferences(id) ON DELETE CASCADE,
        PRIMARY KEY (profile_id, preference_id)
      ) WITHOUT ROWID;
      CREATE INDEX writing_preferences_assigned ON writing_preference_assignments(preference_id, profile_id);

      CREATE TABLE writing_strategies (
        id TEXT PRIMARY KEY,
        active_version INTEGER NOT NULL,
        archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
        FOREIGN KEY (id, active_version) REFERENCES writing_strategy_versions(strategy_id, version)
          DEFERRABLE INITIALLY DEFERRED
      );
      CREATE TABLE writing_strategy_versions (
        strategy_id TEXT NOT NULL REFERENCES writing_strategies(id) ON DELETE CASCADE,
        version INTEGER NOT NULL CHECK (version > 0),
        config TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (strategy_id, version)
      ) WITHOUT ROWID;

      CREATE TABLE writing_feedback (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES activity_projects(id),
        content_id TEXT NOT NULL,
        profile_id TEXT NOT NULL,
        profile_version INTEGER NOT NULL,
        strategy_id TEXT NOT NULL,
        strategy_version INTEGER NOT NULL,
        record TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (profile_id, profile_version) REFERENCES writing_profile_versions(profile_id, version) ON DELETE CASCADE,
        FOREIGN KEY (strategy_id, strategy_version) REFERENCES writing_strategy_versions(strategy_id, version)
      );
      CREATE INDEX writing_feedback_content ON writing_feedback(project_id, content_id, created_at, id);
      CREATE INDEX writing_feedback_profile ON writing_feedback(profile_id, profile_version);
      CREATE TABLE writing_suggestions (
        id TEXT PRIMARY KEY,
        feedback_id TEXT NOT NULL REFERENCES writing_feedback(id) ON DELETE CASCADE,
        config TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
        reviewed_at TEXT,
        preference_id TEXT REFERENCES writing_preferences(id)
      );
      CREATE INDEX writing_suggestions_feedback ON writing_suggestions(feedback_id, id);
      INSERT INTO writing_strategies(id, active_version) VALUES ('x-short', 1);
      INSERT INTO writing_strategy_versions VALUES ('x-short', 1, '{"name":"Short-form X post","description":"","format":"social-post","destination":"X","audience":[],"objective":"Share a specific observation.","structure":["Lead with the observation","Add the most useful detail"],"length":"Keep it concise enough to read in one pass.","qualityCriteria":[],"recommendations":[{"dimension":"conciseness","choice":"brief"}]}', '2026-12-03T00:00:00.000Z');
      INSERT INTO writing_strategies(id, active_version) VALUES ('x-thread', 1);
      INSERT INTO writing_strategy_versions VALUES ('x-thread', 1, '{"name":"X thread","description":"","format":"social-thread","destination":"X","audience":[],"objective":"Explain a sequence or walk through a result.","structure":["Start with the problem or outcome","Develop one point per post","Close with the takeaway"],"length":"Use as many posts as the explanation needs.","qualityCriteria":[],"recommendations":[]}', '2026-12-03T00:00:00.000Z');
      INSERT INTO writing_strategies(id, active_version) VALUES ('technical-blog', 1);
      INSERT INTO writing_strategy_versions VALUES ('technical-blog', 1, '{"name":"Technical blog article","description":"","format":"technical-article","audience":[],"objective":"Explain a technical decision or mechanism.","structure":["Establish context","Explain the approach and tradeoffs","Show evidence and limitations"],"technicalDepth":"Include details a practitioner can evaluate.","qualityCriteria":[],"recommendations":[{"dimension":"technicalDepth","choice":"detailed"}]}', '2026-12-03T00:00:00.000Z');
      INSERT INTO writing_strategies(id, active_version) VALUES ('development-update', 1);
      INSERT INTO writing_strategy_versions VALUES ('development-update', 1, '{"name":"Development update","description":"","format":"development-update","audience":[],"objective":"Communicate verified progress and next steps.","structure":["Summarize what changed","Explain what was verified","Note open work"],"qualityCriteria":[],"recommendations":[]}', '2026-12-03T00:00:00.000Z');
      INSERT INTO writing_strategies(id, active_version) VALUES ('linkedin-post', 1);
      INSERT INTO writing_strategy_versions VALUES ('linkedin-post', 1, '{"name":"Professional LinkedIn post","description":"","format":"social-post","destination":"LinkedIn","audience":[],"objective":"Share a professional lesson grounded in concrete work.","structure":["Open with a concrete observation","Provide enough context to follow it","Close with the practical implication"],"qualityCriteria":[],"recommendations":[]}', '2026-12-03T00:00:00.000Z');
      INSERT INTO writing_strategies(id, active_version) VALUES ('product-announcement', 1);
      INSERT INTO writing_strategy_versions VALUES ('product-announcement', 1, '{"name":"Product announcement","description":"","format":"announcement","audience":[],"objective":"Explain a product change and whom it helps.","structure":["Lead with the change","Describe who can use it and how","Clarify availability and limitations"],"qualityCriteria":[],"recommendations":[]}', '2026-12-03T00:00:00.000Z');
      INSERT INTO writing_strategies(id, active_version) VALUES ('customer-changelog', 1);
      INSERT INTO writing_strategy_versions VALUES ('customer-changelog', 1, '{"name":"Customer-facing changelog","description":"","format":"changelog","audience":[],"objective":"Explain released changes from a customer perspective.","structure":["Group user-visible changes","Describe impact or required action","Link to supporting documentation"],"qualityCriteria":[],"recommendations":[]}', '2026-12-03T00:00:00.000Z');
      INSERT INTO writing_strategies(id, active_version) VALUES ('development-recap', 1);
      INSERT INTO writing_strategy_versions VALUES ('development-recap', 1, '{"name":"Development recap","description":"","format":"development-recap","audience":[],"objective":"Summarize a period of development and its outcomes.","structure":["Set the time frame","Group related changes","Describe outcomes and remaining work"],"qualityCriteria":[],"recommendations":[]}', '2026-12-03T00:00:00.000Z');
    `,
    },
    {
      version: 2,
      name: 'archive-changelog-strategy',
      // Changelog content was removed. The strategy stays readable for past
      // generation runs that reference it, but is no longer offered.
      sql: `
      UPDATE writing_strategies SET archived = 1 WHERE id = 'customer-changelog';
      `,
    },
  ],
}
