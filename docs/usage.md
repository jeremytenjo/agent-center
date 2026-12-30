# Using Agent Center

The home page lists your projects. Choose **Create project** to create a Git repository, or **Add existing project** to register and open an existing repository. Select a listed project to open its agents and workspace; use **Projects** in the workspace header to return to the list.

Every project page keeps a full-height, resizable Agents rail on the left, so conversations stay reachable from the project home, settings, and workspace. Toggle the rail with **Cmd/Ctrl+B** or the title-bar button. The Agent Center Assistant is a built-in `setup-assistant` agent type that every project has automatically; its "Project setup" conversation shows the setup progress and opens automatically while the project needs setup or an AI provider.

Each agent type card in Agent Types settings has a **Fallback models** list under its model and effort. When a conversation's model runs out of credits or hits a usage limit, Agent Center moves the conversation to the first listed model whose provider has not already run out and that can run, at that entry's effort, and sends the last message again. The conversation stays on that model; new conversations start on the type's main model. Drag rows to change the order. A type without a list moves to the cheapest available model of another provider. The lists are personal model settings, layered like the type's model (`typeFallbacks`).

The Agent Center menu-bar icon lists your projects and the active project's preview servers. You can open a project or stop and restart an agent's preview from the menu; restarting retains that agent's port. Closing the window keeps Agent Center running in the menu bar. Choose **Quit Agent Center** from the menu to stop its servers and exit.

The workspace Terminal tab opens a shell in the project's root directory. Use the plus button to add shells, and drag their tabs to rearrange or split them. Terminal sessions survive a workspace reload while the project server is running; use **Restart terminal** if a shell exits.

Select an agent and choose **Preview**. Agent Center starts the project's `web` npm script, or `dev` when no `web` script exists, with `--port <port>`. It displays the result in an Electron browser view. Additional tabs can use the same agent server. The project must have its dependencies and development environment configured. General and feature agents use individual Git worktrees.

## Agent handoffs

You manage a Manager; the Manager manages implementation agents. Start a conversation with the built-in **Manager** type and describe the outcome you want. The Manager proposes an initiative with a scope and execution limits, and an authorization card appears in its conversation. Authorizing it (desktop app only, with a native confirmation) lets the Manager create handoffs, which Agent Center assigns to implementation conversations and runs on its own, even with the window closed.

Routine questions from implementation agents go to the Manager, and the Manager's answer resumes the same run. You are asked only when you need to act: authorizing or re-authorizing scope, a decision the Manager escalated (a card above the Manager's composer), a provider permission (answered in the implementation conversation; a Manager can never answer it), or a failure or limit. The **Handoffs** panel (docked from the workspace toolbar) shows every initiative and handoff, with **Exchange**, **Live Output** and **Artifacts** for each execution attempt, and its counter shows how many actions wait for you. Pause, resume, revoke and cancel are on the initiative. Nothing is merged or deployed automatically. See [Agent handoffs](./agent-handoffs.md) for the details, provider differences and troubleshooting.

## Development knowledge

A development context groups a body of work across conversations, agents and Git revisions. Use `ac knowledge create --feature <feature-id>` for the primary context of an Agent Center feature, or `ac knowledge create --title "Investigate importer retries"` for standalone work. Run `ac knowledge refresh <context-id>` to read the latest feature and indexed Git evidence. For standalone work, use `link-conversation` and `link-revision` to connect sources. A conversation can support more than one context. Use `associate --feature <id>` to give a standalone context a feature owner, or `associate --standalone` to remove that ownership. Association history stays available through `show`.

`refresh` runs locally. Feature requirements, acceptance criteria, discovery evidence, decision approvals, verification, evaluations, merge reviews and archive events are read through the existing feature and activity infrastructure. Only recorded human approvals can support an approved record. Verified outcomes identify the recorded revision and plan. A recorded local merge establishes a repository event. Suggested and strongly inferred Git correlations appear in `show --json` as ambiguous evidence, while explicit, observed and user-confirmed associations can contribute Git records.

`ac knowledge extract <context-id> --authorize-model-use --model <configured-id>` processes a batch of redacted messages. Select a signed-in Claude Code subscription model or an OpenAI, Anthropic, or DeepSeek API-key model from AI Providers. The isolated Claude Code run disables tools, hooks, and session persistence and runs outside the checkout. The project default applies when `--model` is omitted. Use `--completed-only` to limit extraction to recorded turn or session boundaries. Consolidation uses the same authorization and model selection and prioritizes open questions, limitations, approved and superseded decisions, and verified outcomes.

Each batch caps source count and uses UTF-8 bytes as a conservative token estimate. Set `--input-budget` between 7,000 and 19,000 bytes for a smaller context window. The engine keeps adjacent requests and replies together where practical and filters routine agent acknowledgments and exact repeated long text in the same conversation. Long inputs retain marked head and tail excerpts. The preserved conversation retains the full text available to Agent Center. Model citations must quote the visible source verbatim. Establishing whether a quotation supports every detail of a claim still requires review.

Repeat extraction while the JSON response reports `more: true`. Late messages can enter later batches. Successful batches advance checkpoints and unchanged input uses zero model calls. Retry a failed batch with the same command. An abandoned job lease expires after two minutes. `show --json` includes recent private model runs, instruction versions, execution mechanism, bytes, duration, token usage when reported, and generated or deduplicated record counts. Knowledge operations run independently of coding agents and feature operations.

Use `ac knowledge search --feature <id> --type decision --json` to retrieve claims by feature, context, conversation, revision, evidence source, type, provenance, confidence, input completeness and date. Add a phrase for SQLite full-text search. Dates use evidence timestamps where available and record creation time otherwise. The completeness filter reflects the source as captured for the claim. Conversation references also show current coverage. `show --json` includes ownership history, relationships, Git coverage, unresolved correlations and job status. Records and evidence lists are bounded.

### Review and save a repository snapshot

Run `ac knowledge preview <context-id>` and inspect the exact Markdown. Add repeated `--record <id>` flags to select a subset. After review, run `ac knowledge persist <context-id> --digest <review-digest>` with the same selection. The digest binds the write to the reviewed content. Snapshots are human-readable Markdown with YAML frontmatter. Feature snapshots live under `<features.path>/<feature-id>/content/context/`. Standalone snapshots live under `content/context/`.

Snapshot writes stay in the owning content directory, including for archived features. Feature definitions, task verification and archive state retain their existing lifecycle. Use `ac knowledge snapshot <context-id> [--feature <owner-id>]` to read a file directly and `index-snapshot` to rebuild its local index entry. A tracked snapshot remains at its original path after a change of ownership. Review old files before moving or removing them. If a tracked snapshot has manual edits, review and index it before replacing it through the engine.

Permanent activity conversation deletion removes private derived claims that used the conversation, including consolidation input dependencies. It invalidates in-flight results and blocks source replay. Tracked snapshots are separate repository files. Inspect snapshots that reference a deleted source and edit or remove affected content through the repository's normal review process. If the content also needs to be removed from Git history or backups, handle those copies explicitly under your repository's retention policy. Apply the provider’s retention policy separately to data already transmitted. Back up the local database if you need to preserve private context associations, checkpoints and knowledge alongside the portable repository snapshots.

### Verification and model evaluation

`npm test` performs a disk-space check and runs the integration suite with Node's standard test concurrency. Its temporary repositories, SQLite files, profiles and compile caches use a run-owned directory, which is removed after completion or failure. Set `TMPDIR` to use a volume with adequate capacity. Desktop verification also checks available space before building. Tests preserve the host's existing user projects and application data.

The automated suite uses fixture outputs and mocked transports. For an authenticated, synthetic-only quality run, use `node --import tsx scripts/evaluateKnowledge/evaluateKnowledge.ts <configured-Claude-model-id> --authorize-synthetic-subscription-run`. The runner requires a confirmed Claude subscription and sends only the checked-in synthetic fixtures. It makes one extraction and one consolidation call, prints the hand-authored expected records and reported usage, and checks each verbatim citation. Review the returned claims against the fixtures for factual support, useful recall, speculation, and correct approval or verification distinctions.

The 120-message fixture used three model calls and 37,770 input bytes with the revised batching, compared with ten calls and 44,510 bytes before it. The fixture produced one deduplicated record, processed a late message alone, and made zero calls on unchanged inputs. The isolated optimized run took 7.54 ms to process the initial fixture with a mocked model, used 52 KiB of SQLite storage, and averaged 0.42 ms over 100 indexed retrievals. The earlier isolated run took 12.12 ms, used 48 KiB, and averaged 0.44 ms. These are local samples. Fixture token values represent simulated transport usage.

With Sonnet 5.5 and instruction version 3, a manual review found all six expected extraction facts and all five expected consolidation facts. All 15 quotations were present in their cited inputs. One extraction claim speculated that post-expiry retries could create duplicates, an outcome the cited source left unresolved. The consolidation preserved supersession, verification, local merge and deployment uncertainty, the open expiry question, and the ambiguous Git association. Extraction used 2,007 input and 1,292 output tokens in 7.97 seconds. Consolidation used 1,720 input and 884 output tokens in 6.13 seconds. Both reported zero cached tokens. An earlier version-2 trial returned confidence values outside the schema, which prompted explicit confidence instructions in version 3.

## Repository content

Create a post with `ac content create --title "Repository update" --type development-update`.
Pass `--feature <id>` for a feature owner.
The CLI prints the content ID and edit token. Use `ac content show <id> --json` to retrieve
the Markdown body, metadata, media inventory, diagnostics, and current token. Pass that
token as `--expected` when editing, moving, archiving, deleting, or managing attachments.
After a conflict, reload the entry and reconcile your changes before retrying.

`ac content list --all` includes the current checkout and the projects registered in Agent
Center. Filter by owner, type, editorial status, context, tag, or update date.
Use `--project <id>` to select a registered project by its catalog ID. Run
`ac content rebuild` to revalidate and rebuild a project's catalog.

Project entries live in `content/posts/`. Feature entries use the
same paths under the owning directory in the configured feature root. Each entry has
an `index.md` and optional media files beside it. A manually authored post can start
with this Markdown:

```markdown
---
schemaVersion: 1
id: example-development-update
title: Repository update
type: development-update
status: draft
createdAt: 2026-12-03T15:00:00Z
updatedAt: 2026-12-03T15:00:00Z
tags: [engineering]
---

Summarize the change here.
```

Use a unique ID within the project and a portable directory name. Agent Center generates
a UUID and date-prefixed directory by default and preserves both through ordinary edits.
Use `rename` to change the directory or `reassociate --feature <id>` and
`reassociate --standalone` to explicitly move an entry and all its media.

Optional metadata includes `description`, `audience`, `destinations`, `contexts`,
`knowledgeRecords`, `conversations` (objects with `id` and optional `featureId`),
`revisions`, `features`, `relatedPosts`, `media` (objects with `path` and optional
`alt`), `writingProfile`, `writingProfileVersion`, `contentStrategy`, and
`contentStrategyVersion`. Writing references are optional. See the
[Writing Profiles guide](writing-profiles.md) for profile and strategy operations.
Use `--fields '<JSON object>'` to patch metadata and `--body-file <file>` to replace the
body with the contents of a local Markdown file. Content types are extensible
kebab-case strings. Editorial states are `draft`, `in-review`, `approved`, `scheduled`,
`published`, and `archived`. Each `publications` record holds a `destination`, a
`status`, and optional timestamps, URL, or external ID. A published destination
requires a `publishedAt` timestamp and a URL or external ID.

Use `ac content attach <id> --expected <token> --name preview.png --file <source>`,
then link to `preview.png` from Markdown. Supported formats include PNG, JPEG, GIF,
WebP, AVIF, MP4, WebM, MOV, PDF, MP3, and WAV. Use relative Markdown image or file
links. Agent Center checks file signatures and reports missing assets. It accepts
media uploads up to 100 MiB and reports existing Git LFS filters or pointers for
large files. `remove` and `remove-media` require `--confirm-human`.
Copies in Git history, backups, and publications require separate handling.

Use `ac content evidence <id> --json` to inspect available development contexts,
knowledge provenance, Git milestones, and deleted or missing source references.
Existing context snapshots remain under `content/context/` and follow the Knowledge
Engine's own persistence and relocation rules. For repositories known to be public,
the optional local Git setting `agentcenter.repositoryVisibility=public` enables a
draft exposure warning in entry inspection.

The same-origin Vite API accepts JSON `POST /api/content` requests with an
`operation` of `list`, `load`, `evidence`, `rebuild`, or `mutate`. For mutations,
send a `mutation` object containing an `action`. Upload bytes with
`POST /api/content/media?id=<id>&expected=<token>&name=<filename>` and a content type
of `application/octet-stream`. Requests select another registered project with its
`projectId`. List results are paginated with `limit`, `offset`, and `nextOffset`.
