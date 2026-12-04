# Content generation in Agent Center

Content Studio turns selected development evidence into editable posts and changelog drafts. It uses the existing Activity, Git, Development Knowledge, Writing Profiles, Content Strategies, and repository Content Management systems. The renderer accesses these systems through the local Vite API.

## Discovery and editorial workflow

SQLite queues a changed context once when relevant knowledge changes, Git records a verification or merge milestone, or the Git index records implementation activity. The existing reconciliation schedule drains this queue in bounded batches. Refresh discovery requests another batch. Discovery considers technical usefulness, verification, source coverage, and novelty within a context. The Git heuristic requires a specific technical subject and changes to both implementation and test or benchmark files. It excludes content-only commits and uses the commit as evidence of the change, with a separate check for claims about test execution or measured results.

An opportunity has a stable project and context identity, a source fingerprint, evidence coverage, suggested formats, and an explanation of why it appeared. Users can select, dismiss, defer, or archive it. Evidence updates preserve those decisions. Saving a draft can convert a suggested or selected opportunity. Repository metadata links each opportunity to all its related drafts and adaptations. Several opportunities from one project can contribute to one article.

Open **Content Studio → Opportunities** to inspect stories and source evidence, recover drafts, or start generation. The generation form also accepts development contexts, knowledge record IDs, feature IDs, conversation IDs, Git revisions or ranges, approved merge review IDs, existing editorial entries, and manual topics. It supports a project recap from recent opportunities. Development Context and the Markdown editor offer shortcuts for their respective sources.

The format picker includes X posts and threads, technical articles, development updates, LinkedIn posts, announcements, showcases, technical discoveries, tutorials, recaps, and customer changelogs. Content Strategies define their presentation. The picker also includes formats from configured strategies. A default personal profile can prefill the selection, and the editor can choose a project brand or a historical profile or strategy version.

## Generation, evidence, and review

The preview keeps development evidence, the writing identity, and the content strategy in separate bounded inputs. The Writing Profiles resolver applies project restrictions, selects up to four relevant examples within an 8 KB budget, and surfaces structured conflicts before a generation request. The model receives examples as style material. An authorization binds the exact input, model, execution mechanism, and account selection. The same pipeline drafts and revises content. Revisions can start from the editor's changes and can be compared with the current repository entry before applying them.

The server uses the existing isolated text-model executor for API-based models and authenticated Claude Code. Model calls require authorization for the selected inputs. A separate opt-in action requests model-assisted claim review. Draft outputs contain source references for each factual block. Deterministic validation matches quotations, checks numbers and units, verifies full commit IDs, and checks claims about approval, verification, local merge, release, and deployment against their corresponding evidence. Exact verified or approved statements can be marked supported. Paraphrases and interpretations still need editorial judgment. Advisory model output remains separate from the deterministic assessment.

Drafts start in private SQLite storage. The Markdown editor saves an explicit draft to the owning feature's `content/posts` or `content/changelog` directory, or under project content for standalone or cross-feature work. Repository writes keep stable IDs, optimistic tokens, atomic content writes, and existing media ownership. Saved Markdown contains portable development and writing references. Private provenance includes the original draft, citations, model, mechanism, instruction version, generation time, and run metrics. Media suggestions indicate when something should be captured or supplied. Editors attach authorized assets through the existing media inspector.

Private recovery retains editor changes with the original Git checkout and repository conflict token. On return, changing the file on disk is detected before the user applies recovered edits. Private unsaved generation edits can also be reopened. Recovery retains up to 24 editor drafts per project for 14 days. Private generation drafts can be reopened and discarded. Approved entries support feedback tied to the original generation. Separate feedback categories preserve the distinction between stylistic and factual changes. An optional model can propose stylistic preferences from the approved revision. The existing Writing Profiles approval path controls which suggestions become profile rules.

## Changelog policy and privacy

The default policy suggests changelogs after a recorded approved merge. Projects can choose manual-only generation or explicitly authorize private automatic preparation after future approved merges using pinned profile and strategy versions and a selected execution mechanism. Grouping uses a five-minute settling period to consolidate eligible merges into a larger release draft. Automatic preparation omits writing examples. The scheduler claims jobs durably and uses revision keys to prevent overlapping drafts. Editors can prepare a range manually, supply release and deployment evidence separately, and apply a proposed revision to an existing draft using its current token.

Deleted or superseded development evidence is checked during generation and before saving. Knowledge deletion and conversation tombstones invalidate affected private outputs and queued results. Existing repository files and Git history retain their normal lifecycle. A model invocation that already completed its network transmission cannot retract the input. The UI warns that saved drafts inherit repository visibility. Generation does not publish or commit content.

## Verification

The repository suite passed 845 tests. The targeted generation and writing checks passed 16 tests, including the same-origin generation route. Chromium passed three Content Studio tests, and the packaged macOS suite passed six. TypeScript type checking passed.

- The fixture-based Content Generation tests cover discovery, dismissal, structured validation, model authorization and concurrency, source deletion, draft and recovery writes, real local Git range classification, and approved-merge draft deduplication. The established suite also exercises activity collection and Agent Center feature, standalone, and external adapter paths.
- Chromium component tests exercise the authorization gate and existing Content Studio editor behavior. The packaged macOS smoke drives discovery, a bounded tool-free fixture model, claim review, and repository draft persistence through the UI. It also exercises the existing editor, project scopes, evidence inspection, and SQLite shutdown.
- The live evaluation used authenticated Claude Code with `sonnet` and a synthetic local indexing scenario. The draft preserved the 500-file scope, 180 ms and 65 ms medians, and 10-run count. It separated the unapproved parallel hashing idea from the measured change and preserved the absence of customer or public-release evidence. Manual review found no invented measurements, customer outcomes, or personal anecdotes. The validator marked one exact verified statement as supported, three items for human review, and two as inferred. The run took 20.8 seconds with 2,135 reported input tokens, 2,430 reported output tokens, and 2.25 ms of deterministic validation.
- The fixture benchmark used three projects, 720 editorial entries, 180 opportunity contexts, and 400 writing examples. It included four examples in the generation context and eight simultaneous requests for the same draft. It used a fixture model for timing and deduplication.

| Fixture measurement | Result |
| --- | ---: |
| Initial discovery for 180 changed contexts | 64.32 ms |
| Discovery on unchanged input | 0.34 ms and zero contexts processed |
| Cold generation preview and context assembly | 414.85 ms |
| Simultaneous request deduplication | 1 model call and 7 duplicate requests deferred |
| Fixture model and result validation | 25 ms and 1.46 ms, respectively |
| Repository draft save | 83.41 ms |
| Private recovery write and read | 0.36 ms and 11.80 ms, respectively |
| Global content filtering | 0.56 ms median and 1.38 ms p95 |
| SQLite growth for evidence and generation fixtures | 598,016 bytes |

The packaged fixture opened and displayed the initial Content Studio list in 418 ms, aggregated projects in 207 ms, and opened the Markdown editor in 1,709 ms. [Opportunities](../test-results/content-generation/opportunities.png) · [Evidence and authorization](../test-results/content-generation/evidence-and-authorization.png) · [Draft and claim review](../test-results/content-generation/draft-and-claims.png)

The benchmark measures a local fixture rather than a production workload. The browser and packaged tests use simulated development data. A live external coding-agent session has not been replayed from authorized intake through publication-ready review. That check requires an explicitly selected external test session and approval to transmit its preserved evidence. Automatic opportunity discovery is deterministic and depends on available Git or extracted knowledge. Manual and model-assisted editorial review remain available for stories it misses. Dates and coverage follow the evidence received from the existing activity and knowledge engines.

Run the benchmark with `node --import tsx scripts/benchmarkContent/benchmarkContent.ts`. Run the live synthetic evaluation with `node --import tsx scripts/evaluateContentGeneration/evaluateContentGeneration.ts --authorize-synthetic-model-use --model=sonnet` from an authenticated Claude Code installation.
