# Writing Profiles

A personal profile follows the local Agent Center installation across projects. A project brand profile belongs to the current project's activity identity. Set at most one personal profile as the default with `profile.default`. Lists put that profile first. Context resolution takes an explicit profile ID and strategy ID. Use a personal profile when writing in your own voice about a project, or choose its brand profile when writing on its behalf.

A new profile needs only a name and scope. Add voice characteristics, audience, preferred and discouraged expressions, and restrictions as you need them. The validated contracts enumerate fields for tone, punctuation, formality, storytelling, technical depth, formatting, and other aspects of voice.

## CLI and local API

`ac writing <operation> --data '<JSON object>'` sends the operation and its fields. Use `--data-file <file>` for larger payloads and `--root <project>` to select a project. The commands also work through `npm run ac -- writing ...`.

`POST /api/writing` accepts the same fields plus `operation` in a JSON body. The API uses the server's configured project and a same-origin loopback connection. It serves private responses with `Cache-Control: no-store`. Feature-scoped sessions are denied access to writing management.

```sh
ac writing profile.create --data '{"scope":"personal","input":{"name":"My writing","instructions":{"voice":{"directness":"Name the problem early."}}}}'
ac writing profile.list
ac writing strategy.list
ac writing context.resolve --data '{"input":{"profileId":"PROFILE_ID","strategyId":"technical-blog","format":"technical-article","qualities":["technical explanation"]}}'
```

Lists accept `limit` and `offset`. Profile, preference, and strategy lists accept `archived: true` to include archived records. For profile and example updates, pass `expectedVersion` to reject an edit based on an older profile version. Update operations take complete configuration objects.

| Operations                                                                                                                                     | Fields and behavior                                                                                                                                                                                                                        |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `profile.create`                                                                                                                               | `scope` of `personal` or `project-brand`, and profile `input`.                                                                                                                                                                             |
| `profile.list`, `profile.get`, `profile.versions`                                                                                              | Get and versions take `id`. Get accepts an optional numeric `version`.                                                                                                                                                                     |
| `profile.update`, `profile.default`, `profile.archive`, `profile.restore`, `profile.delete`                                                    | Take `id`. Update also takes profile `input`. Delete requires `confirm: true` or CLI `--confirm-human`. Restore unarchives the profile.                                                                                                    |
| `profile.derive`                                                                                                                               | Takes `id` and historical `version`. Creates a new active version using historical voice instructions, including profile restrictions, while retaining the current profile name, description, preference assignments, and example library. |
| `profile.export`, `profile.import`                                                                                                             | Export takes `id`, optional `version`, and selected `exampleIds`. Import takes the portable object as `input`.                                                                                                                             |
| `example.list`, `example.get`, `example.create`, `example.update`, `example.delete`                                                            | Take `profileId`. Get, update, and delete also take the example `id`. Get and list accept an optional profile `version`. Create and update take example `input`. Delete requires confirmation.                                             |
| `preference.list`, `preference.get`, `preference.create`, `preference.update`, `preference.archive`, `preference.restore`, `preference.assign` | List accepts `profileId` as a filter. Create takes `scope` and preference `input`. Get, update, archive, restore, and assign take the preference `id`. Update takes `input`. Assign takes `profileId` and `assigned`.                      |
| `strategy.list`, `strategy.get`, `strategy.versions`, `strategy.create`, `strategy.update`, `strategy.archive`, `strategy.restore`             | Create and update take strategy `input`. Get, versions, update, archive, and restore take `id`. Get accepts an optional strategy `version`.                                                                                                |
| `feedback.list`, `feedback.get`, `feedback.record`, `feedback.delete`, `suggestion.review`                                                     | List accepts `contentId`. Get and delete take the feedback `id`. Record takes feedback `input`. Review takes `feedbackId`, suggestion `id`, and an `approved` or `rejected` decision. Delete and review require confirmation.              |
| `context.resolve`, `brand.inspect`                                                                                                             | Resolve takes `input` with `profileId`, `strategyId`, and `format`. Inspect reads the project's optional guidelines.                                                                                                                       |

The field definitions and validation limits are in [writing.schema.ts](../src/schemas/writing.schema.ts).

## Curating examples and preferences

Supply example text with the metadata or import an explicitly selected UTF-8 Markdown or text file. Use `user-authored` or `external-inspiration` as the classification. Add the original author, source URL, notes, audience, tags, and the qualities you like and dislike where relevant.

```sh
ac writing example.create \
  --data '{"profileId":"PROFILE_ID","input":{"title":"A useful opening","format":"technical-article","classification":"user-authored","likes":["opening"]}}' \
  --text-file examples/opening.md
```

Relative imports stay within the current directory. To select a file elsewhere, pass its absolute path. The HTTP API accepts supplied text and has no file-path import field. A personal example can specify `allowedProjectIds` to restrict retrieval and export. The resolver also checks the current restriction when looking up a historical revision.

Approved preferences can be shared across profiles of the same ownership scope. Each has an instruction, a `mandatory` or `flexible` intent, optional formats, and an `enabled` flag. Archiving deactivates it for assigned active profiles. Feedback records distinguish stylistic, factual, requirements, platform, mixed, and other corrections. Within the owning project, a record links to repository content and the profile and strategy versions used. Drafts and edits can be stored as explicit text or retained references. Model and execution references are optional. A confirmed suggestion approval creates an approved preference and assigns it to the profile. Rejection leaves the suggestion inactive.

## Strategy and writing context

The initial local strategies cover short-form X posts, X threads, technical blog articles, development updates, LinkedIn posts, product announcements, and development recaps. The former customer-facing changelog strategy is archived. Edit or extend them through the strategy operations. Format, audience, structure, length, publishing destination, and objective are strategy fields. Picking another strategy keeps the same voice.

The resolver reads effective instructions from the requested profile version and selects approved preferences for the requested format. It scores example revisions using indexed matches on format, platform, audience, and user-assigned liked qualities. It breaks ties by update time and stable ID. The default returns up to five examples with at most 12,000 UTF-8 bytes of reference text. Adjust `maxExamples` up to 20 and `maxReferenceBytes` up to 65,536. Excerpts are marked when truncated and retain attribution. Future callers can obtain independently verified facts from the existing content evidence and Development Knowledge operations.

For machine-checked conflicts, add a `position` with `dimension`, `choice`, and `stance` to a mandatory rule. Strategy `recommendations` can declare the same dimension and a choice. For example, use `conciseness`, `brief`, and `avoid` to flag the starter X strategy's brief recommendation. Context includes conflicts and sets `requiresReview`. Conflicting structured recommendations are omitted from the returned guidance. Free-form guidance remains available for editorial review and semantic conflicts in prose require a reader's judgment.

## Repository metadata and brand guidelines

In content frontmatter, use optional `writingProfile`, `writingProfileVersion`, `contentStrategy`, and `contentStrategyVersion`. Store version numbers as strings in YAML, for example `writingProfileVersion: "2"`. Missing identities or versions yield catalog and entry warnings. Markdown bodies remain readable when a referenced private profile is unavailable. Profile edits and deletion leave published or draft Markdown references as they were authored.

A project may keep portable brand instructions at `content/brand-guidelines.md`. For a profile with `useBrandGuidelines: true`, its versioned YAML frontmatter owns the voice and profile-level restrictions. SQLite owns profile identity, assignments, historical snapshots, and private editorial data. Keep the profile's private `instructions` empty in this mode. Other brand profiles may maintain their own voice entirely in SQLite. The Markdown body is available for human-readable explanatory material.

```markdown
---
schemaVersion: 1
instructions:
  voice:
    tone: Specific and plainspoken.
    technicalDepth: Explain the user-visible behavior before implementation details.
  restrictions:
    - instruction: Describe only outcomes verified for this release.
---

# Brand guidelines

Use these guidelines for product communications.
```

Current profile retrieval and context resolution detect changes to the instructions and create a version with a source digest. A missing or invalid document is reported when the current instructions are requested. Historical versions remain available. To derive from a historical set of repository guidelines, first check out or edit the document to match that version. Profiles use the checkout associated with the local project identity.

## Portability, deletion, and recovery

`profile.export` returns versioned JSON containing approved instructions and preferences. Examples are included only by explicit ID. Active exports include assigned, unarchived preferences, including disabled ones. Historical exports represent the effective snapshot. Portable files omit feedback and credentials and carry the original example attribution. Import validates the whole package and rejects collisions and deleted identities transactionally. A brand is associated with the project selected at import. Guidelines from a repository-backed profile import as private instructions until explicitly set up with a repository document.

```sh
ac writing profile.export --data '{"id":"PROFILE_ID","exampleIds":["EXAMPLE_ID"]}' --json > writing-profile.json
ac writing profile.import --data-file writing-profile.json --root /path/to/target-project
```

Importing into the same installation detects identities already in use. Example and feedback deletion require confirmation. Example deletion purges all text and example revisions, including access from historical profile versions. Profile deletion purges profile versions, examples, and related feedback. Independently approved preferences keep their own lifecycle. Deletion reports whether SQLite's write-ahead log could be checkpointed. Prior backups, exported files, repository and Git history, and external copies have their own retention. Recovering a pre-deletion backup can restore records that existed when it was made.

Writing records are private operational data in the installation's SQLite database. Run `npm run db:backup` to make a consistent owner-only backup. Use the existing SQLite check, migration, and recovery workflow when restoring a backup. [Local database recovery](local-database.md)

## Implementation and verification

The `writing-profiles` migration adds scoped profiles, profile versions, versioned examples with deduplicated bodies and indexed facets, approved preferences and profile assignments, versioned strategies, project-scoped feedback and suggestions, and deletion markers. A Content Management migration indexes optional Markdown references for live diagnostics. Repository content remains authoritative for Markdown. User-entered data and imported examples are validated and treated as reference material. Workflows use the shared SQLite migration and transaction infrastructure, the registered project identity, and the existing CLI and Vite API. Profile management and context resolution run locally with zero provider calls.

The scope ends at manual management, versioned editorial records, and retrieval. Content Studio, AI drafting, automated preference learning, and publishing are future work. Conflict detection covers structured positions and format mismatches. Derivation restores historical voice instructions while retaining current library and editorial assignments.

### Benchmark

Run `node --import tsx scripts/benchmarkWriting/benchmarkWriting.ts`. The fixture used three Git projects, 12 profiles, and 1,200 examples with 5,757,780 bytes of reference text. Timings are over 101 sequential calls on Node 26.13.1 and macOS arm64.

| Operation                              |  Median | 95th percentile |
| -------------------------------------- | ------: | --------------: |
| Retrieve an active profile and version | 0.14 ms |         0.54 ms |
| Select 20 example summaries            | 0.42 ms |         2.35 ms |
| Resolve bounded writing context        | 0.60 ms |         1.43 ms |
| Create a profile version               | 0.25 ms |         0.68 ms |
| Revise example metadata                | 0.46 ms |         1.46 ms |

The fixture used 9,842,688 additional SQLite bytes. Creating 101 profile revisions and 101 example metadata revisions added 180,224 bytes. The 1,200 stored text bodies and their total byte count stayed constant.

### Verification results

- `npm run test -- --test-concurrency=4` passed all 836 tests on the final retry, including eight Writing Profiles scenarios and the existing Content Management suite. One preceding run left a WAL file after the database integration test shut down its servers. The test passed in isolation and on the full retry.
- `npm run typecheck`, formatting and lint checks for the new code, and `git diff --check` passed.
- The focused suite verified scope isolation, historical version retrieval, privacy restrictions on historical exports, backup recovery, local file import, and same-origin API behavior. The CLI import and context test observed zero provider executions and zero fetch calls.
