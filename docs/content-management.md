# Content Management implementation report

Agent Center manages posts through its CLI and same-origin Vite API.
Each entry is a directory containing one Markdown document and any attachments.
The version 1 YAML contract carries a stable ID, editorial state, timestamps,
relationships, publication records, and optional Writing Profiles references.
Types use extensible kebab-case metadata. Publishing requires recorded evidence for
a destination. Changelog entries were removed: the CLI and API refuse to create
them, and existing `content/changelog/` directories are no longer discovered. See
[Content in the usage guide](usage.md#repository-content) for command examples and
the manual authoring format.

## Content Studio

Each project has its own Content Studio tab; there is no app-level Content Studio
page. Its views are **Posts** and **Content Studio Settings**.

- **Posts** is the homepage: every post with its editorial status and publishing
  status, as a table or a board (the choice is remembered). **Create post** and
  **Content Studio Settings** sit at the top right.
- The board has a column per editorial status. Drag a post, or use its **Move to**
  menu, between Draft, In review, Approved and Archived. Scheduled and Published
  are set by publishing (see [Content Studio publishing](content-publishing.md)), so
  they are not drop targets and their posts can only be archived.
- **Content Studio Settings** holds **Sources** (Conversations), **Writing Settings** (Writing Profiles and Content Strategies) and
  **Publishing Accounts**.
- **Writing Style** and **Video Style** each have a global style (Agent Center
  settings > Content Studio, stored in the local database) and an optional
  project override. The override is a tracked file in the project,
  `content/writing-style.md` or `content/video-style.md`: the file existing means
  the project overrides the global style, saving from settings writes it
  atomically, and **Use global style** deletes it. Editing the file directly
  works too. A link or folder in its place is ignored and refused on save.
- An open post shows its editor, its publishing section and a **Content Agent**
  chat. Each post has one conversation, always of the built-in Content Agent type.
  Its id is derived from the post's content id on the server, so the post file
  never stores a local conversation id. The conversation runs at the repository
  root with full access to the post's file and media; it leaves editorial status
  and publishing to the person. Like other conversations it is local state in the project's app data folder
  (`conversations/`) and is not committed.

## Ownership and synchronization

Project-wide entries use `content/posts/`. Feature entries
use the same paths inside the owning feature directory resolved from the project's
declarative configuration. Both active and archived features use the same content
operations. Archive state, approvals, planned definitions, and task evidence retain
their existing mutation paths.

Single-project discovery walks those directories and validates manual entries as
well as entries created through Agent Center. Global discovery uses the existing
registered-project list. An explicit rename or ownership move carries the whole
entry directory and its stable ID, relationships, publication records, and media.

The activity scheduler receives existing file watcher events, with startup and
periodic reconciliation as fallbacks. Catalog reads also reconcile, so CLI commands
see edits from external editors and Git checkouts. Reconciliation compares each
entry's relative path and file metadata with the previous scan, revalidates changed
entries, and deletes stale index rows. Editorial-only commits remain content
activity. Mixed commits retain their implementation activity. Feature history and
task scope checks exclude independent editorial paths.

## Storage and editing

The `content_entries` and `content_facets` tables live in the existing local SQLite
database. They hold checkout and ownership keys, editorial summaries, dimensions for
filtering, content fingerprints, scan stamps, media metadata, and diagnostics.
Repositories store Markdown bodies and attachment bytes. The list can filter by
project, owning feature, category, type, status, context, tag, and update date.
Search matches the indexed title and description.

Edits use optimistic tokens and the application's SQLite writer lock. Markdown
writes stage a temporary file and atomically replace `index.md`. Uploads use
exclusive target creation. Media renames stage the destination, rewrite relative
Markdown and frontmatter references, and then remove the old file. A crash during
a multi-file operation can leave an unreferenced asset or a hidden staging
directory. Inspect a staging directory before clearing it. During a media rename,
either Markdown revision has its referenced file available. The filesystem and
SQLite commit separately, so a subsequent scan reconciles an index that missed
a successful filesystem operation.

Media validation checks filenames, file signatures, links, size, and existing Git
LFS attributes or pointers. Sources stay inside their owning directories, with
symbolic-link and hard-link checks. The CLI imports an explicitly selected local
file, while the HTTP API accepts uploaded bytes. Filesystem deletion requires
explicit authorization. Copies in Git history, backups, and external publications
require separate handling.

## Evidence and privacy

An entry can retrieve a bounded evidence package from the Knowledge and Git
Activity Engines. Records retain their provenance, confidence, and source
completeness. The package distinguishes recorded Git milestones from declared
release references and reports missing or permanently deleted sources. Evidence results contain structured records and source metadata. Deleted
conversations are excluded. Existing
context snapshots remain in `content/context/` under the Knowledge Engine's
persistence and ownership rules.

Publication verification relies on editor-supplied evidence. Release and deployment
evidence is recorded separately from merge history. A local visibility setting can
identify a public repository and surface a warning when inspecting unpublished content. Malformed
frontmatter is diagnosed in the catalog and can be repaired in a text editor.

## Benchmark

Run the reproducible fixture with
`node --import tsx scripts/benchmarkContent/benchmarkContent.ts`. The measured run
used Node 26.13.1 on arm64 macOS with three generated Git projects, 720 entries,
typical-length Markdown, custom feature roots for two projects, and 180 small
thumbnail fixtures. Query timing covers the warmed SQLite catalog and excludes
filesystem reconciliation.

| Operation                                    | Measured result |
| -------------------------------------------- | --------------: |
| Initial discovery and indexing               |       635.20 ms |
| Unchanged reconciliation                     |        44.30 ms |
| Markdown parses skipped on the unchanged run |      720 of 720 |
| One Markdown edit through the core API       |        36.35 ms |
| Filtered global query, median over 101 runs  |         0.33 ms |
| Filtered global query, 95th percentile       |         0.55 ms |
| SQLite page growth from indexing             | 1,945,600 bytes |

The benchmark covers local fixture repositories and small attachments. Real
repositories, network filesystems, and large video transfers can behave differently.

## Verification

- The full suite passed 827 tests with `npm run test -- --test-concurrency=4`.
  The first run encountered three disk-space errors and one runtime startup
  failure. All four cases passed on the retry.
- A follow-up run passed 27 tests covering the final content code, including
  Git checkout reconciliation and legacy project IDs, plus Knowledge Engine,
  Git Activity, and task scope regressions.
- `npm run typecheck` passed.
