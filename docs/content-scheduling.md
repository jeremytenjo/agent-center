# Daily Content Studio scheduling

Settings → Content Studio → Scheduling defines a daily routine: enable it, choose
1–24 posts and their distinct publication times, a draft-generation time, and an
IANA time zone. Daily automation is off until enabled. The existing automatic
plan-scheduling switch still decides whether completed drafts' proposed schedules
are automatically accepted or await confirmation.

A project's Content Studio → Settings → Scheduling inherits these defaults. Editing
a field overrides only that field. Post count is the length of `postingTimes`, so
count and times always move together. Use global default removes one override;
Reset all removes all overrides when saved. Global changes affect inherited values.
Existing drafts and scheduled posts are not moved by settings changes.

Global defaults extend `publishing-preferences.json` in global app data with `daily`.
Project overrides live in tracked `content-scheduling.json` beside
`agent-center.config.ts` (at the root without a config). For example:

```json
{
  "postingTimes": ["10:00", "16:00"],
  "generationTime": "07:00"
}
```

Missing fields inherit; `{}` or deleting the override file restores full inheritance.
Invalid files are reported rather than silently ignored. The UI writes the file;
commit it normally to share project overrides with other checkouts.

Agent Center's existing desktop scheduler starts each day's generation on the Mac
selected to publish the project. Keep that setting enabled on one Mac only. Preview
keeps its scheduler disabled by default. Run claims and conversation ids are stored
in the project's machine-local `daily-content-runs.json`, outside the checkout.

Each posting time belongs to a publication day. A time after the generation time
publishes the same day; a time at or before it publishes the next day. With drafts
at `21:00` and posts at `09:00`, `13:00` and `18:00`, each evening's run drafts the
next day's three posts. Times may mix both.

A run counts distinct posts already planned, scheduled or published on each
publication day, then creates drafts for that day's remaining future slots. Each draft has its own Content Agent
conversation and uses the project's context and writing preferences. The agent
writes about development work no other post covers and proposes a schedule for
every configured destination only after completing the draft. When there is no new
work left to write about, it archives the empty draft, so the routine schedules up
to the daily count until it runs out of new posts; incomplete drafts and drafts
finished after their intended time remain unscheduled. Missing context or publishing
destinations are reported in the post conversation.

Late starts fill only the current run's future slots; they do not generate a backlog for past
days. Nonexistent DST times are skipped; repeated times use their first occurrence.
A day is claimed before agent work begins. Restarts and concurrent servers cannot
start it again. A startup failure is recorded and not automatically retried; inspect
the run error and any created post conversations. A `started` run means agent work
was dispatched, not that the generated drafts finished successfully.
