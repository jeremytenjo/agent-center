# Post videos

Content Studio post videos are made with
[HyperFrames](https://github.com/heygen-com/hyperframes) in every project, by
every agent runtime. The Content Agent's prompt carries the rules
(`CONTENT_AGENT_TYPE_PROMPT` in `src/schemas/contentAgentPrompt.ts`):

- The agent reads the HyperFrames skill's `SKILL.md` from the project's
  `.agents/skills/hyperframes/`, `~/.agents/skills/hyperframes/` or
  `~/.claude/skills/hyperframes/`, so Claude, Codex, Antigravity and DSH follow
  the same instructions. Without the skills it runs
  `npx --yes hyperframes@latest` and asks the person to install them
  (`npx skills add heygen-com/hyperframes --all`).
- The look comes from the Video style setting: a global style in Agent Center
  settings > Content Studio > Video Style, which every project uses, and an
  optional override in a project's Content Studio settings > Video Style,
  saved in the project as `content/video-style.md`.
  Without either, Agent Center's default applies (`DEFAULT_VIDEO_STYLE` in
  `src/modules/content/core/videoStyle/defaultVideoStyle.ts`): full-frame
  walkthrough clips with no captions or other text, one per user task. The effective
  style is added to every Content Agent conversation's instructions
  (`conversationInstructions`), like the Writing style.
- The product is shown with real footage: recordings or screenshots of the
  running app with fictional data. HyperFrames adds the titles, captions,
  callouts, zooms and transitions around it; it never recreates the product UI.
- The HyperFrames project lives in `<post folder name>/` in the project's video
  work folder, `videos/` in its app data folder (local, never committed; the
  Content Agent's instructions name the path), and the rendered MP4 goes into
  the post folder.

## Clips in the default style

Agent Center ships the tools the default style uses in `scripts/contentVideos/`;
Content Agent instructions give their absolute paths under `AGENT_CENTER_HOME`:

- `frameRecorder.mjs` records a web app with the project's own Playwright:
  device-pixel screenshots (1728x1117 at scale 2, so 3456x2234) taken about
  every 100 ms only inside each `recorder.capture(page, actions)` call, encoded
  at 30 fps as BT.709-tagged H.264. `withRecorder(workDir, file, fn)` returns
  the caption segments clamped to the clip's length.
- `captionedClip.html` is the HyperFrames composition: the top 3456x1914 of the
  recording above a 320 px `#101217` caption bar (`#f3f6f5`, system-ui 600,
  130 px), one timed caption per segment. The default style uses it without the
  caption paragraphs and with the video at the full 3456x2234 frame; a style
  that wants captions keeps them.

Untagged recordings decode with shifted colours in HyperFrames, which renders
through Chrome; that is why the recorder tags BT.709.

In this repository the footage comes from the scenarios below.

## Recording

```sh
npm run post-video -- <scenario>      # for example: npm run post-video -- emailThreads
npm run post-video                    # every scenario
```

Each scenario in `scripts/postVideos/scenarios/<name>.video.ts` is a Playwright
test that:

1. launches the desktop app from this checkout on a temporary project, as the
   e2e specs do (`launchDemoApp`), as the shipped Agent Center build and with
   `demoClaude` answering agent turns from the scenario's scripted replies;
2. stages fictional data in the real UI: `fakeMailbox` and `demoMailbox` for
   email, `stageProjectList` and `stageNotifications` for desktop IPC lists;
3. drives the app with `demoActions` (paced clicks, typing, touch swipes) while
   `recordWindowVideo` captures the Electron window directly at 60fps via
   `chromeMediaSourceId` + `MediaRecorder` (phone and transparent-overlay
   recordings use `recordScreencast`);
4. writes the MP4 into the post folder: `composeMacVideo` frames the window
   with its real corners and traffic lights (from `screencapture -l`), and
   `composePhoneVideo` frames the phone layout (`recordPostVideo({ phone: true })`,
   a 390x844 browser on the same Agent Center server).

That recording is the footage, not the finished video: move it into the post's
HyperFrames project as an asset and render the finished video into the post
folder in its place.

Because `recordWindowVideo` captures the native macOS window framebuffer
directly, Browser panel native views appear automatically. If a scenario falls
back to `smoothCapture: false`, `nativeViews: true` mirrors native views via
`mirrorNativeViews` so the CDP screencast sees them. `demoStorefront` serves a
fictional shop for Browser panel scenarios, and a scripted reply's `browser`
steps drive the panel through the real browser control bridge.

The recording opens a real window on your screen for a minute or two, and
`screencapture` needs Screen Recording permission for the terminal.

## Rules

- Use fictional people, accounts, projects and conversations only. Never point a
  scenario at a real inbox, project or conversation, and keep real paths off
  screen (the temporary project is named `storefront`).
- Change the scenario, not the MP4. Re-run it after a UI change so the video
  stays true to the app.
- Check key frames before publishing:
  `ffmpeg -ss <seconds> -i <video> -frames:v 1 frame.png`.
- Alt text in the post's front matter says the data is fictional.

## Debugging

- `POST_VIDEO_PEEK=<folder>` saves a screenshot of the first frame and skips the
  recording.
- `POST_VIDEO_KEEP=1` keeps the raw screencast frames and prints their folder.
- A failing scenario saves what the screen showed to
  `test-results/post-videos/<post>-failure.png`.
