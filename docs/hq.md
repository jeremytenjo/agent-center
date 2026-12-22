# HQ

HQ is a project tab that holds the project's pages, the Personal Assistant's
journal entries (standups, briefs, retros, step-backs) and the project's
PostHog analytics. It replaces the Notes tab.

The code lives in the `hq` module (`src/modules/hq/{core,server,ui}`).

## Decisions

| #   | Decision           | Choice                                                                                                              |
| --- | ------------------ | ------------------------------------------------------------------------------------------------------------------- |
| 1   | Name               | HQ, replacing the Notes tab                                                                                         |
| 2   | Existing notes     | `agent-center.notes.md` and its images move into `hq/` as the page `notes`                                          |
| 3   | Storage            | Pages, entries, charts and dashboards are all tracked in the repository under `hq/`                                 |
| 4   | Page shape         | Nested pages with a sidebar tree, `/` commands, drag to reorder siblings, links between pages; no databases in v1   |
| 5   | Entries            | Ordinary editable pages under `hq/journal/`                                                                         |
| 6   | Cross-project runs | One entry per project with that project's part only                                                                 |
| 7   | Write path         | The `agent-center-hq` MCP server, addressed by HQ project id (never a path)                                         |
| 8   | Asking             | "Ask Personal Assistant" in HQ and "Ask about this" on every page                                                   |
| 9   | Analytics          | Configurable dashboard; the assistant creates charts as validated chart specs; charts embed in pages as live blocks |
| 10  | PostHog access     | One personal API key per project, in the macOS Keychain                                                             |
| 11  | Phone              | Read and edit HQ pages and entries; keys, analytics settings and charts stay desktop only                           |
| 12  | Order              | Editor, pages, entries, analytics, phone                                                                            |
| 13  | Process            | Built directly, not through the feature workflow                                                                    |

Phone access to HQ pages (decision 11) is the approved decision that widens the
phone allowlist; see `docs/phone-access.md`.

## Rich text standard

- Tiptap (`src/components/markdown/MarkdownEditor`) is the only rich-text editor. It
  stores Markdown, never editor JSON, and offers a `/` command menu.
- `MarkdownView` (`src/components/markdown/MarkdownView`) is the read-only renderer
  (react-markdown with GFM, raw HTML skipped). Chat messages keep their own
  renderer because they stream and link project files.
- `markdownDocumentClass` (`src/utils/lib/markdownDocumentClass`) is the one set of
  document styles; the editor and the view both use it, so a page looks the
  same while editing and reading.
- CodeMirror stays the source editor in Files.

## Layout on disk

`hq/` sits next to `agent-center.config.ts` (at the root without a config).

```
hq/
  hq.json                  order of pages per folder, analytics settings
  notes.md                 a page; its id is `notes`
  roadmap.md               a page with sub-pages
  roadmap/q1.md            id `roadmap/q1`
  journal/2026/12/2026-12-18-standup.md
  assets/                  images pasted into any page
  charts/<chart-id>.json   chart specs
  dashboards/main.json     the dashboard layout
```

- A page is Markdown with front matter (`title`, optional `icon`). The editor
  edits the body; the title is a separate field.
- A journal entry is a page whose front matter also has `kind` (`standup`,
  `brief`, `retro`, `step-back`, `note`), `date` and optional `job`.
- Page ids are folder paths of lowercase slugs. Reserved top-level names
  (`journal`, `assets`, `charts`, `dashboards`) are not pages.
- Charts embed in a page as a fenced block, so the Markdown stays portable:

  ````
  ```hq-chart
  signups-by-day
  ```
  ````

## Chart spec

A chart is data, never code. Agent Center validates it with Zod, runs its
HogQL query server-side with the project's key, and draws it with shadcn
Chart (Recharts).

```json
{
  "id": "signups-by-day",
  "title": "Signups by day",
  "description": "Last 30 days",
  "query": "SELECT toDate(timestamp) AS day, count() AS signups FROM events WHERE event = 'signed_up' AND timestamp > now() - INTERVAL 30 DAY GROUP BY day ORDER BY day",
  "chart": { "type": "line", "x": "day", "y": ["signups"] }
}
```

Types: `line`, `area`, `bar`, `pie`, `number`, `table`. Results are capped at
500 rows. The dashboard (`dashboards/main.json`) lists chart ids with a size
(`sm`, `md`, `lg`); the person adds, removes, resizes and reorders them.

## Personal Assistant

- The global Personal Assistant writes to HQ through the `agent-center-hq` MCP
  server: `hq_list_projects`, `hq_list_pages`, `hq_read_page`,
  `hq_write_page`, `hq_write_entry`, `hq_list_charts`, `hq_save_chart`,
  `hq_add_to_dashboard`, `hq_run_query`.
- Tools take an HQ project id: a hash of the registered project's path that
  `hq_list_projects` returns. The server resolves it against the desktop
  host's `projects.json`; a path is never accepted.
- Jobs that cover several projects write one entry per project. Entries are
  tracked in Git, so they never hold secrets or private email content.
- "Ask Personal Assistant" and "Ask about this" open the Projects window's
  Personal Assistant through the desktop bridge (`askPersonalAssistant`) and
  start a conversation whose subject is `{ kind: 'hq', projectId, pageId? }`.

## PostHog

- Each project stores its own personal API key in the Keychain (service
  `Agent Center PostHog`, account = HQ project id). `hq/hq.json` keeps only the
  host and PostHog project id.
- Queries go to `POST {host}/api/projects/{id}/query/` with a `HogQLQuery`.
  Keys never reach the browser, the phone or the agent.
- A new dashboard starts with error-tracking charts over `$exception` events
  and an event-volume chart.

## Phone

Paired phones have all of HQ, including analytics, charts, images, deletes
and settings, since phone access opened every feature (see `docs/phone-access.md`).

## Work

1. Editor standard: `MarkdownView`, shared styles, `/` command menu.
2. Pages: module core and routes, notes migration, HQ tab with tree and editor.
3. Entries: journal view, MCP server, Ask buttons, job instructions.
4. Analytics: Keychain key, HogQL client, chart specs, dashboard, chart blocks.
5. Phone: allowlist and a phone HQ view.

Tests cover page ids and path containment, notes migration, entry naming,
chart spec validation, project id resolution, the MCP tools and the phone
allowlist.
