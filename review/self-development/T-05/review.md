# T-05 review: Add the Electron Preview workspace panel

Reviewer: claude-review (self-review under the human's standing authorization; same model as the implementer).

Diff: src/components/ElectronPreview/ElectronPreviewPanel.tsx, src/pages/WorkspacePage/WorkspacePage.tsx, tests/electronPreviewUi.test.ts — all T-05 writable files.

## AC-03 (panel part)

- WorkspacePage asks /api/electron-preview for the active workspace and adds the "Electron Preview" panel only when the app depends on electron.
- The panel streams status and frames over SSE; frames go straight to an <img> (no React re-render per frame). Clicks, drags, moves (rAF-throttled), wheel, and keys are mapped into the app's CSS pixels through the letterboxed frame (mirrorPoint) and sent to /api/electron-preview/input.
- States: not Electron, cannot start (with the reason), stopped (one Start action), starting (progress and output over the mirror), running (Show Window, Restart, Stop, window picker when several), error (reason, output, Restart). Title-case button labels, shadcn primitives, semantic tokens.

## Live check

This branch's server was run against a small real Electron app with the desktop bridge stubbed in the browser pane. The panel opened from the workspace tabs, Start launched the app, the mirror showed its window (panel-running.jpg), a click in the panel pressed the app's button, which changed to "Clicked" (panel-after-mirrored-click.png), and Stop returned to the Start state and ended the app (panel-stopped.png).

## Findings

- fixed during the live check: the frame image sized the flex layout (1280 px frames pushed the dock off screen); it is now absolutely positioned inside the mirror.
- correction: the review first said the flaky terminal test passed when rerun alone. It did not: that single rerun also failed (flaky-terminal-retest.log, '' !== 'survived'). Three more reruns on this branch passed (flaky-terminal-reruns.log), and three runs on main passed too, so it fails intermittently on both and this branch does not touch terminal code. The earlier E-01 run's note was wrong; a corrected run is recorded.
