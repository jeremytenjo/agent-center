# Daily Content Studio scheduling

Settings → Content Studio → Scheduling defines a daily routine: enable it, choose
1–24 posts and their distinct publication times, a draft-generation time, and an
IANA time zone. Daily automation is off until enabled. Until changed, drafts are
generated at 23:30 for three posts the next day, at 09:00, 13:00 and 18:00, in the Mac's time zone. The existing automatic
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

At the generation time, a run starts one Content Agent conversation (titled
`Daily posts · <day>`, with the Content Agent type's preferred model). It reviews
the work since the previous run (the day before, for the first run), writes one draft for each change no existing post covers, orders
them strongest first and schedules them into the open posting slots it is given, one
post per slot, with an entry for every configured destination. When nothing new is
worth a post, it writes none.

Open slots are every future posting time over the next 30 days, filled day by day.
A day offers its post count minus the distinct posts already planned, scheduled or
published that day, and never a time another post already takes. With drafts at
`23:30` and posts at `09:00`, `13:00` and `18:00`, five drafts take the next day's
three slots and the first two of the day after. Drafts beyond the offered slots stay
unscheduled.

Projects take turns. The scheduler starts one project's nightly run at a time
(`dailyContentSource`) and starts the next due project only once the previous
run's conversation has finished, or after three hours. A run that waits past
midnight still counts for its night for up to eight hours after its generation
time. Beyond that, late starts never backfill past slots or missed days.

A run also keeps clear of other projects on this Mac: a slot within 15 minutes of
another project's post to one of the same destinations moves 15 minutes later, up
to two hours (`spreadPostingSlots`), so projects sharing an account do not all
post at 09:00. Nonexistent DST times are skipped; repeated times use their first occurrence.
A day is claimed before agent work begins. Restarts and concurrent servers cannot
start it again. A startup failure is recorded and not automatically retried; inspect
the run error and its conversation. A `started` run means agent work was
dispatched, not that the drafts finished successfully.
