/*
 * The built-in video style: full-frame walkthrough clips of the real product,
 * with no captions. Kept free of Node APIs: the settings UI shows it.
 */

export const DEFAULT_VIDEO_STYLE = [
  'Clips: one clip per user task, usually 2 to 4 per post, each 8 to 20 seconds. Name them `01 - <user task>.mp4`, `02 - <user task>.mp4` and so on (letters, digits, spaces, dots, hyphens and underscores; under 20 MB each). Each clip shows 2 to 4 steps, each with one visible change on screen. No captions or other text: the post explains the clips.',
  'Format: 3456x2234 at 30 fps, H.264 with `+faststart`, no sound. The recording fills the whole frame, with no caption bar, title card, end card, window frame, overlays or burned-in text.',
  "Recording: the real product, full frame. For a web app, use Agent Center's frame recorder at a 1728x1117 viewport with device scale factor 2: put each step's actions in their own `recorder.capture(page, ...)` call, and wait for the page to settle (no skeletons or spinners) before each capture. For a desktop app, record its window at Retina resolution and scale it to 3456 wide. Encode any recording you make yourself as BT.709 and tag it (`-vf scale=out_color_matrix=bt709 -colorspace bt709 -color_primaries bt709 -color_trc bt709`), or its colours shift in HyperFrames.",
  "Packaging: build each clip from Agent Center's captioned clip template (HyperFrames) without its caption paragraphs, with the video at the full 3456x2234 frame (`top: 0`, `height: 2234px`), and render it into the post folder. Keep raw recordings in the clip's HyperFrames project, never in the post folder.",
  'Review: look at each finished clip as a contact sheet (`ffmpeg -i <clip> -vf "fps=1,scale=576:-2,tile=3x3" -frames:v 1 sheet.png`). Every step must be visible and match the post, with no blank, loading or skeleton frames, no text added on top and no development widgets. Re-record or re-time until clean.',
].join('\n\n')
