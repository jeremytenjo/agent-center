# Post videos

Content Studio post videos show the real Agent Center: a recording of the running
app with fictional data, framed as a macOS window (or a phone) on a stock macOS
wallpaper. They are never recreated in HTML, HyperFrames or another tool. The
Content Agent's prompt carries the same rule (`CONTENT_AGENT_TYPE_PROMPT`).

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
