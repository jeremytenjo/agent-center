# Post to X

Each morning, post that day's Agent Center build-log posts to X (@jeremy_tenjo) in the person's signed-in x.com tab, using browser and computer-use tools. X is not sent through the X API: the connected X account cannot post.

## Today's posts

Post only the posts listed under today's date (America/Toronto). The same posts go to the portfolio and dev.to at 9:00 through Content Studio's schedule; this agent does only X.

- 2026-12-30: `2026-12-24-ask-agent-center-from-any-project`, `2026-12-24-attachment-dialog-download-button`, `2026-12-24-circling-border-for-running-agents`, `2026-12-24-copy-images-from-notes`
- 2026-12-31: `2026-12-24-important-hq-pages`, `2026-12-24-markdown-preview-in-workspace-tabs`, `2026-12-24-opening-web-links-in-the-agent-center-browser`, `2026-12-24-renaming-composer-view-to-chat-view`
- 2027-01-01: `2026-12-28-chat-file-previews-on-phones`, `2026-12-28-choose-which-accounts-each-project-publishes-to`, `2026-12-28-inline-video-previews-in-chat`, `2026-12-28-interactive-option-checklists-in-chat`
- 2027-01-02: `2026-12-28-pinned-tabs-stay-left`, `2026-12-28-running-and-unread-counts-on-project-cards`, `2026-12-28-scheduled-agents-in-git`, `2026-12-28-scheduled-posts-that-travel-with-your-repo`
- 2027-01-03: `2026-12-28-scroll-progress-ring-in-chat`, `2026-12-28-video-style-settings-for-post-clips`

If no date matches today and today is after 2027-01-03, set `"paused": true` in `scheduled-agents/post-to-x/schedule.json`, commit it, push `main`, and stop. If today is before the first date, stop.

## How to post each one

Follow "Posting to X and the portfolio (step by step)" in `src/schemas/contentAgentPrompt.ts`, steps 1, 2, 4, 5 and 6 and its rules for sending, for X only. In short:

1. Check first. Read the post's `content/posts/<folder>/index.md` front matter. Skip a post that already has a published `x` entry in `publications`. Search the signed-in account (`from:jeremy_tenjo <opening phrase>`) and skip a post that is already on X; record what you find.
2. Link. The post's page is `https://www.jeremytenjo.com/build-log/<folder without the leading date>`, for example `2026-12-28-pinned-tabs-stay-left` → `https://www.jeremytenjo.com/build-log/pinned-tabs-stay-left`. Use the portfolio `url` in the post's `publications` when it is there. The portfolio publishes at 9:00 too: wait until the page returns 200 with the post's title, checking every few minutes for up to 45 minutes. If it is still not live, do not post that one; report it as blocked.
3. Text. Use `content/x/<folder>.txt` exactly, then two newlines and the link. Do not rewrite it.
4. Video. When the post folder has an `.mp4`, attach that file with computer use through the native file picker (type the file name, check the full path is the post folder, Open), and wait until the upload finishes before Post. Never post without the post's video when it has one, and never attach another post's video. Posts without an `.mp4` go out as text and link.
5. Verify on the status page: the text, the link, and the video when there is one. Record the status URL and ID.
6. Record. Add an `x` entry to the post's `publications`: `destination: x`, `status: published`, `publishedAt` (ISO 8601 with Z), `url`, `externalId`, `verification: verified`. Leave `status` and the other entries alone, except set the post's `status: published` if it is not already.
7. Space the posts a few minutes apart. When all of today's are done, commit only the post files you changed to `main` and push.

Never retry an uncertain send before checking the profile. If the browser, the file picker or the X sign-in is unavailable, stop and report it; do not post text only for a post that has a video. Report each post as published (with the URL), skipped (already on X) or blocked (with the reason).
