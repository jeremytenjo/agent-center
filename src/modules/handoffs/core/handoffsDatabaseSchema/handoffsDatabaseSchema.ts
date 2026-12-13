import type { DatabaseSchema } from '../../../../core/database/databaseSchemas/databaseSchemas'

/**
 * Initiatives, their authorizations, handoffs and their history. These are
 * non-rebuildable operational records: conversations stay authoritative in
 * their JSON files and are referenced by id, never copied. Triggers make the
 * immutable parts (scope versions, dispatched revisions, ended authorizations,
 * finished runs, events) immutable at the storage level too.
 */
export const handoffsDatabaseSchema: DatabaseSchema = {
  owner: 'handoffs',
  description:
    'Manager initiatives, initiative authorizations, handoffs, revisions, runs, events and deliveries',
  migrations: [
    {
      version: 1,
      name: 'create initiative and handoff tables',
      sql: `
      CREATE TABLE initiatives (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES activity_projects(id),
        manager_conversation_id TEXT NOT NULL,
        title TEXT NOT NULL,
        objective TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('draft', 'awaiting_authorization', 'authorized', 'active', 'awaiting_decision', 'paused', 'completed', 'failed', 'cancelled')),
        current_scope_version INTEGER NOT NULL CHECK (current_scope_version >= 1),
        authorization_id TEXT,
        source_message_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        closed_at TEXT,
        closed_reason TEXT,
        UNIQUE (id, project_id, manager_conversation_id),
        FOREIGN KEY (authorization_id, id) REFERENCES initiative_authorizations(id, initiative_id),
        CHECK ((status IN ('completed', 'failed', 'cancelled')) = (closed_at IS NOT NULL))
      ) STRICT;
      CREATE INDEX initiatives_by_manager ON initiatives(project_id, manager_conversation_id, created_at, id);
      CREATE INDEX initiatives_by_status ON initiatives(project_id, status, created_at, id);
      CREATE INDEX initiatives_by_project ON initiatives(project_id, created_at, id);

      CREATE TABLE initiative_scope_versions (
        initiative_id TEXT NOT NULL REFERENCES initiatives(id),
        version INTEGER NOT NULL CHECK (version >= 1),
        scope_json TEXT NOT NULL,
        limits_json TEXT NOT NULL,
        reason TEXT,
        source_message_id TEXT,
        created_by_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (initiative_id, version)
      ) STRICT;
      CREATE TRIGGER initiative_scope_versions_immutable
      BEFORE UPDATE ON initiative_scope_versions
      BEGIN
        SELECT RAISE(ABORT, 'Initiative scope versions are immutable.');
      END;

      CREATE TABLE initiative_authorizations (
        id TEXT PRIMARY KEY,
        initiative_id TEXT NOT NULL,
        scope_version INTEGER NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('active', 'superseded', 'revoked', 'closed')),
        limits_json TEXT NOT NULL,
        authorized_by_json TEXT NOT NULL,
        authorized_at TEXT NOT NULL,
        note TEXT,
        ended_at TEXT,
        ended_by_json TEXT,
        ended_reason TEXT,
        UNIQUE (id, initiative_id),
        FOREIGN KEY (initiative_id, scope_version) REFERENCES initiative_scope_versions(initiative_id, version),
        CHECK ((status = 'active') = (ended_at IS NULL))
      ) STRICT;
      CREATE UNIQUE INDEX initiative_one_active_authorization ON initiative_authorizations(initiative_id) WHERE status = 'active';
      CREATE TRIGGER initiative_authorizations_end_once
      BEFORE UPDATE ON initiative_authorizations
      WHEN OLD.status <> 'active'
        OR NEW.initiative_id IS NOT OLD.initiative_id
        OR NEW.scope_version IS NOT OLD.scope_version
        OR NEW.limits_json IS NOT OLD.limits_json
        OR NEW.authorized_by_json IS NOT OLD.authorized_by_json
        OR NEW.authorized_at IS NOT OLD.authorized_at
        OR NEW.note IS NOT OLD.note
      BEGIN
        SELECT RAISE(ABORT, 'An authorization can only be ended, once.');
      END;

      CREATE TABLE handoffs (
        id TEXT PRIMARY KEY,
        initiative_id TEXT NOT NULL,
        project_id TEXT NOT NULL,
        manager_conversation_id TEXT NOT NULL,
        title TEXT NOT NULL,
        objective TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('draft', 'ready', 'queued', 'implementing', 'clarification_required', 'awaiting_review', 'changes_requested', 'accepted', 'failed', 'cancelled')),
        current_revision INTEGER NOT NULL DEFAULT 0 CHECK (current_revision >= 0),
        related_handoff_id TEXT REFERENCES handoffs(id),
        source_message_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        closed_at TEXT,
        UNIQUE (id, initiative_id),
        FOREIGN KEY (initiative_id, project_id, manager_conversation_id) REFERENCES initiatives(id, project_id, manager_conversation_id),
        CHECK ((status IN ('accepted', 'cancelled')) = (closed_at IS NOT NULL)),
        CHECK (related_handoff_id IS NULL OR related_handoff_id <> id)
      ) STRICT;
      CREATE INDEX handoffs_by_initiative ON handoffs(project_id, initiative_id, created_at, id);
      CREATE INDEX handoffs_by_manager ON handoffs(project_id, manager_conversation_id, created_at, id);
      CREATE INDEX handoffs_by_status ON handoffs(project_id, status, created_at, id);
      CREATE TRIGGER handoffs_keep_identity
      BEFORE UPDATE ON handoffs
      WHEN NEW.initiative_id IS NOT OLD.initiative_id
        OR NEW.project_id IS NOT OLD.project_id
        OR NEW.manager_conversation_id IS NOT OLD.manager_conversation_id
        OR NEW.current_revision < OLD.current_revision
        OR (OLD.status IN ('accepted', 'cancelled') AND NEW.status IS NOT OLD.status)
      BEGIN
        SELECT RAISE(ABORT, 'A handoff cannot move between initiatives, lose revisions, or reopen once closed.');
      END;

      CREATE TABLE handoff_revisions (
        handoff_id TEXT NOT NULL,
        revision INTEGER NOT NULL CHECK (revision >= 1),
        initiative_id TEXT NOT NULL,
        scope_version INTEGER NOT NULL,
        objective TEXT NOT NULL,
        instructions TEXT NOT NULL,
        details_json TEXT NOT NULL,
        reason TEXT,
        source_message_id TEXT,
        created_by_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        committed_at TEXT,
        PRIMARY KEY (handoff_id, revision),
        FOREIGN KEY (handoff_id, initiative_id) REFERENCES handoffs(id, initiative_id),
        FOREIGN KEY (initiative_id, scope_version) REFERENCES initiative_scope_versions(initiative_id, version)
      ) STRICT;
      CREATE TRIGGER handoff_revisions_immutable
      BEFORE UPDATE ON handoff_revisions
      WHEN OLD.committed_at IS NOT NULL
        OR NEW.committed_at IS NULL
        OR NEW.handoff_id IS NOT OLD.handoff_id
        OR NEW.revision IS NOT OLD.revision
        OR NEW.initiative_id IS NOT OLD.initiative_id
        OR NEW.scope_version IS NOT OLD.scope_version
        OR NEW.objective IS NOT OLD.objective
        OR NEW.instructions IS NOT OLD.instructions
        OR NEW.details_json IS NOT OLD.details_json
        OR NEW.reason IS NOT OLD.reason
        OR NEW.source_message_id IS NOT OLD.source_message_id
        OR NEW.created_by_json IS NOT OLD.created_by_json
        OR NEW.created_at IS NOT OLD.created_at
      BEGIN
        SELECT RAISE(ABORT, 'Handoff revisions are immutable; only their first dispatch is recorded.');
      END;

      CREATE TABLE handoff_assignments (
        id TEXT PRIMARY KEY,
        handoff_id TEXT NOT NULL REFERENCES handoffs(id),
        project_id TEXT NOT NULL REFERENCES activity_projects(id),
        conversation_id TEXT NOT NULL,
        assigned_by_json TEXT NOT NULL,
        assigned_at TEXT NOT NULL,
        ended_at TEXT,
        ended_reason TEXT,
        UNIQUE (id, handoff_id)
      ) STRICT;
      CREATE UNIQUE INDEX handoff_one_current_assignment ON handoff_assignments(handoff_id) WHERE ended_at IS NULL;
      CREATE INDEX handoff_assignments_by_conversation ON handoff_assignments(project_id, conversation_id, assigned_at);
      CREATE TRIGGER handoff_assignments_end_once
      BEFORE UPDATE ON handoff_assignments
      WHEN OLD.ended_at IS NOT NULL
        OR NEW.handoff_id IS NOT OLD.handoff_id
        OR NEW.project_id IS NOT OLD.project_id
        OR NEW.conversation_id IS NOT OLD.conversation_id
        OR NEW.assigned_by_json IS NOT OLD.assigned_by_json
        OR NEW.assigned_at IS NOT OLD.assigned_at
      BEGIN
        SELECT RAISE(ABORT, 'An assignment can only be ended, once.');
      END;

      CREATE TABLE handoff_runs (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES activity_projects(id),
        initiative_id TEXT NOT NULL,
        handoff_id TEXT NOT NULL,
        revision INTEGER NOT NULL,
        authorization_id TEXT NOT NULL,
        scope_version INTEGER NOT NULL,
        assignment_id TEXT NOT NULL,
        destination_conversation_id TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('reserved', 'running', 'completed', 'failed', 'interrupted', 'cancelled')),
        activity_session_id TEXT,
        provider_session_id TEXT,
        provider_turn_id TEXT,
        workspace_id TEXT,
        workspace_branch TEXT,
        report_message_id TEXT,
        failure TEXT,
        created_at TEXT NOT NULL,
        started_at TEXT,
        completed_at TEXT,
        FOREIGN KEY (handoff_id, revision) REFERENCES handoff_revisions(handoff_id, revision),
        FOREIGN KEY (handoff_id, initiative_id) REFERENCES handoffs(id, initiative_id),
        FOREIGN KEY (authorization_id, initiative_id) REFERENCES initiative_authorizations(id, initiative_id),
        FOREIGN KEY (assignment_id, handoff_id) REFERENCES handoff_assignments(id, handoff_id),
        CHECK ((status IN ('completed', 'failed', 'interrupted', 'cancelled')) = (completed_at IS NOT NULL))
      ) STRICT;
      CREATE UNIQUE INDEX handoff_one_active_run_per_conversation ON handoff_runs(project_id, destination_conversation_id) WHERE status IN ('reserved', 'running');
      CREATE UNIQUE INDEX handoff_one_active_run_per_handoff ON handoff_runs(handoff_id) WHERE status IN ('reserved', 'running');
      CREATE INDEX handoff_runs_by_handoff ON handoff_runs(handoff_id, created_at, id);
      CREATE INDEX handoff_runs_by_initiative ON handoff_runs(initiative_id, status);
      CREATE INDEX handoff_runs_by_conversation ON handoff_runs(project_id, destination_conversation_id, created_at);
      CREATE TRIGGER handoff_runs_finish_once
      BEFORE UPDATE ON handoff_runs
      WHEN OLD.status IN ('completed', 'failed', 'interrupted', 'cancelled')
        OR NEW.handoff_id IS NOT OLD.handoff_id
        OR NEW.revision IS NOT OLD.revision
        OR NEW.authorization_id IS NOT OLD.authorization_id
        OR NEW.scope_version IS NOT OLD.scope_version
        OR NEW.assignment_id IS NOT OLD.assignment_id
        OR NEW.destination_conversation_id IS NOT OLD.destination_conversation_id
      BEGIN
        SELECT RAISE(ABORT, 'A finished handoff run cannot change, and a run keeps its revision, authorization and destination.');
      END;

      CREATE TABLE handoff_deliveries (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES activity_projects(id),
        initiative_id TEXT NOT NULL,
        handoff_id TEXT NOT NULL,
        revision INTEGER,
        run_id TEXT REFERENCES handoff_runs(id),
        source_conversation_id TEXT NOT NULL,
        destination_conversation_id TEXT NOT NULL,
        purpose TEXT NOT NULL CHECK (purpose IN ('implementation_instructions', 'implementation_report', 'clarification_request', 'clarification_response', 'revision_instructions', 'review_feedback', 'failure_notification')),
        message_id TEXT,
        status TEXT NOT NULL CHECK (status IN ('pending', 'delivered', 'failed', 'cancelled')),
        idempotency_key TEXT NOT NULL,
        attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
        failure TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (project_id, idempotency_key),
        FOREIGN KEY (handoff_id, initiative_id) REFERENCES handoffs(id, initiative_id),
        FOREIGN KEY (handoff_id, revision) REFERENCES handoff_revisions(handoff_id, revision),
        CHECK (source_conversation_id <> destination_conversation_id)
      ) STRICT;
      CREATE INDEX handoff_deliveries_by_handoff ON handoff_deliveries(handoff_id, created_at, id);
      CREATE INDEX handoff_deliveries_pending ON handoff_deliveries(project_id, status, updated_at);
      CREATE TRIGGER handoff_deliveries_settle_once
      BEFORE UPDATE ON handoff_deliveries
      WHEN OLD.status IN ('delivered', 'cancelled')
        OR NEW.handoff_id IS NOT OLD.handoff_id
        OR NEW.purpose IS NOT OLD.purpose
        OR NEW.idempotency_key IS NOT OLD.idempotency_key
        OR NEW.source_conversation_id IS NOT OLD.source_conversation_id
        OR NEW.destination_conversation_id IS NOT OLD.destination_conversation_id
        OR NEW.attempt_count < OLD.attempt_count
      BEGIN
        SELECT RAISE(ABORT, 'A settled delivery cannot change, and a delivery keeps its identity.');
      END;

      CREATE TABLE handoff_events (
        sequence INTEGER PRIMARY KEY AUTOINCREMENT,
        id TEXT NOT NULL UNIQUE,
        project_id TEXT NOT NULL REFERENCES activity_projects(id),
        initiative_id TEXT NOT NULL REFERENCES initiatives(id),
        handoff_id TEXT REFERENCES handoffs(id),
        run_id TEXT REFERENCES handoff_runs(id),
        delivery_id TEXT REFERENCES handoff_deliveries(id),
        type TEXT NOT NULL,
        actor_json TEXT NOT NULL,
        scope_version INTEGER,
        revision INTEGER,
        authorization_id TEXT,
        details_json TEXT NOT NULL,
        occurred_at TEXT NOT NULL
      ) STRICT;
      CREATE INDEX handoff_events_by_initiative ON handoff_events(initiative_id, sequence);
      CREATE INDEX handoff_events_by_handoff ON handoff_events(handoff_id, sequence);
      CREATE TRIGGER handoff_events_append_only_update
      BEFORE UPDATE ON handoff_events
      BEGIN
        SELECT RAISE(ABORT, 'Handoff events are append-only.');
      END;
      CREATE TRIGGER handoff_events_append_only_delete
      BEFORE DELETE ON handoff_events
      BEGIN
        SELECT RAISE(ABORT, 'Handoff events are append-only.');
      END;
    `,
    },
    {
      version: 2,
      name: 'add implementation reports and dispatch recovery markers',
      sql: `
      CREATE TABLE handoff_reports (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES activity_projects(id),
        initiative_id TEXT NOT NULL,
        handoff_id TEXT NOT NULL,
        revision INTEGER NOT NULL,
        run_id TEXT NOT NULL UNIQUE REFERENCES handoff_runs(id),
        conversation_id TEXT NOT NULL,
        outcome TEXT NOT NULL CHECK (outcome IN ('completed', 'partial', 'blocked', 'failed')),
        report_json TEXT NOT NULL,
        submitted_at TEXT NOT NULL,
        FOREIGN KEY (handoff_id, initiative_id) REFERENCES handoffs(id, initiative_id),
        FOREIGN KEY (handoff_id, revision) REFERENCES handoff_revisions(handoff_id, revision)
      ) STRICT;
      CREATE INDEX handoff_reports_by_handoff ON handoff_reports(handoff_id, submitted_at);
      CREATE TRIGGER handoff_reports_immutable_update
      BEFORE UPDATE ON handoff_reports
      BEGIN
        SELECT RAISE(ABORT, 'Implementation reports are immutable.');
      END;
      CREATE TRIGGER handoff_reports_immutable_delete
      BEFORE DELETE ON handoff_reports
      BEGIN
        SELECT RAISE(ABORT, 'Implementation reports are immutable.');
      END;

      ALTER TABLE handoffs ADD COLUMN attention_reason TEXT;
      ALTER TABLE handoff_runs ADD COLUMN report_requested_at TEXT;
      ALTER TABLE handoff_deliveries ADD COLUMN submitted_at TEXT;
      CREATE INDEX handoffs_awaiting_dispatch ON handoffs(project_id, status) WHERE status = 'queued';
      CREATE INDEX handoff_runs_active ON handoff_runs(project_id, status) WHERE status IN ('reserved', 'running');
    `,
    },
    {
      version: 3,
      name: 'add run execution correlation and observability snapshots',
      sql: `
      ALTER TABLE handoff_runs ADD COLUMN base_commit_sha TEXT;
      ALTER TABLE handoff_runs ADD COLUMN head_commit_sha TEXT;
      ALTER TABLE handoff_runs ADD COLUMN instruction_message_id TEXT;
      ALTER TABLE handoff_runs ADD COLUMN report_request_message_id TEXT;
      ALTER TABLE handoff_runs ADD COLUMN model_id TEXT;
      ALTER TABLE handoff_runs ADD COLUMN runtime_kind TEXT;

      CREATE TABLE handoff_run_snapshots (
        run_id TEXT PRIMARY KEY REFERENCES handoff_runs(id),
        project_id TEXT NOT NULL REFERENCES activity_projects(id),
        conversation_id TEXT NOT NULL,
        snapshot_json TEXT NOT NULL,
        captured_at TEXT NOT NULL
      ) STRICT;
      CREATE INDEX handoff_run_snapshots_by_conversation ON handoff_run_snapshots(project_id, conversation_id);
    `,
    },
    {
      version: 4,
      name: 'add Manager-mediated clarifications',
      sql: `
      CREATE TABLE handoff_clarifications (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES activity_projects(id),
        initiative_id TEXT NOT NULL,
        handoff_id TEXT NOT NULL,
        run_id TEXT NOT NULL REFERENCES handoff_runs(id),
        revision INTEGER NOT NULL,
        scope_version INTEGER NOT NULL,
        implementation_conversation_id TEXT NOT NULL,
        manager_conversation_id TEXT NOT NULL,
        source TEXT NOT NULL CHECK (source IN ('agent_tool', 'runtime_question')),
        runtime_question_id TEXT,
        question_json TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('awaiting_manager', 'awaiting_user', 'answered', 'resolved', 'cancelled', 'expired', 'failed')),
        escalation_json TEXT,
        decision_json TEXT,
        response_json TEXT,
        outcome_note TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        resolved_at TEXT,
        FOREIGN KEY (handoff_id, initiative_id) REFERENCES handoffs(id, initiative_id),
        FOREIGN KEY (handoff_id, revision) REFERENCES handoff_revisions(handoff_id, revision),
        CHECK (implementation_conversation_id <> manager_conversation_id)
      ) STRICT;
      CREATE INDEX handoff_clarifications_by_run ON handoff_clarifications(run_id, created_at);
      CREATE INDEX handoff_clarifications_by_handoff ON handoff_clarifications(handoff_id, created_at);
      CREATE INDEX handoff_clarifications_open ON handoff_clarifications(project_id, status) WHERE status IN ('awaiting_manager', 'awaiting_user', 'answered');
      CREATE UNIQUE INDEX handoff_clarifications_one_open_per_run ON handoff_clarifications(run_id) WHERE status IN ('awaiting_manager', 'awaiting_user', 'answered');
      CREATE UNIQUE INDEX handoff_clarifications_runtime_question ON handoff_clarifications(run_id, runtime_question_id) WHERE runtime_question_id IS NOT NULL;
      CREATE TRIGGER handoff_clarifications_keep_history
      BEFORE UPDATE ON handoff_clarifications
      WHEN OLD.status IN ('resolved', 'cancelled', 'expired', 'failed')
        OR NEW.question_json IS NOT OLD.question_json
        OR NEW.run_id IS NOT OLD.run_id
        OR NEW.manager_conversation_id IS NOT OLD.manager_conversation_id
        OR NEW.implementation_conversation_id IS NOT OLD.implementation_conversation_id
        OR (OLD.response_json IS NOT NULL AND NEW.response_json IS NOT OLD.response_json)
        OR (OLD.decision_json IS NOT NULL AND NEW.decision_json IS NOT OLD.decision_json)
      BEGIN
        SELECT RAISE(ABORT, 'A clarification keeps its question, answer, and decision; a settled one cannot change.');
      END;
      CREATE TRIGGER handoff_clarifications_no_delete
      BEFORE DELETE ON handoff_clarifications
      BEGIN
        SELECT RAISE(ABORT, 'Clarifications are kept as history.');
      END;
    `,
    },
    {
      version: 5,
      name: 'add structured Manager reviews',
      sql: `
      CREATE TABLE handoff_reviews (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES activity_projects(id),
        initiative_id TEXT NOT NULL,
        handoff_id TEXT NOT NULL,
        revision INTEGER NOT NULL,
        run_id TEXT REFERENCES handoff_runs(id),
        reviewer_conversation_id TEXT NOT NULL,
        decision TEXT NOT NULL CHECK (decision IN ('accepted', 'changes_requested')),
        feedback TEXT,
        assessment_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (handoff_id, initiative_id) REFERENCES handoffs(id, initiative_id),
        FOREIGN KEY (handoff_id, revision) REFERENCES handoff_revisions(handoff_id, revision)
      ) STRICT;
      CREATE INDEX handoff_reviews_by_handoff ON handoff_reviews(handoff_id, created_at);
      CREATE INDEX handoff_reviews_by_run ON handoff_reviews(run_id);
      CREATE TRIGGER handoff_reviews_append_only_update
      BEFORE UPDATE ON handoff_reviews
      BEGIN
        SELECT RAISE(ABORT, 'Reviews are kept as history.');
      END;
      CREATE TRIGGER handoff_reviews_append_only_delete
      BEFORE DELETE ON handoff_reviews
      BEGIN
        SELECT RAISE(ABORT, 'Reviews are kept as history.');
      END;
    `,
    },
    {
      version: 6,
      name: 'mirror pending provider permissions and index Manager waits',
      // A privileged provider approval is the user's whatever else the run is
      // waiting on, so attention reads it from the run instead of from the
      // handoff status a Manager-routed clarification also uses. Only active
      // runs count; a finished run keeps the value as history. Attention finds
      // a handoff's active run through handoff_one_active_run_per_handoff, so
      // the column needs no index of its own. The new index serves the
      // shared-checkout check of which implementations wait on a Manager,
      // which otherwise scanned every clarification.
      sql: `
      ALTER TABLE handoff_runs ADD COLUMN permission_requested_at TEXT;
      CREATE INDEX handoff_clarifications_waiting_on_manager ON handoff_clarifications(project_id, manager_conversation_id) WHERE status IN ('awaiting_manager', 'awaiting_user');
    `,
    },
  ],
}
