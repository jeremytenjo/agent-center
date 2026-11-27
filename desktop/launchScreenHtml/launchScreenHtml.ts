/**
 * The first thing a new window shows, while its server is still starting.
 * The orb is the center of the app icon, cropped out of the rounded square.
 */
export function launchScreenHtml(props: { logoDataUrl: string }): { html: string } {
  return {
    html: `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="color-scheme" content="dark">
<title>Agent Center</title>
<style>
  * { box-sizing: border-box; }
  html, body { height: 100%; }
  body {
    margin: 0;
    background: #070708;
    color: #f5f5f5;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    -webkit-app-region: drag;
    app-region: drag;
    user-select: none;
    overflow: hidden;
  }
  .waves {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }
  .stage {
    position: relative;
    z-index: 1;
    height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
  }
  .mark {
    width: 188px;
    height: 188px;
    border-radius: 50%;
    overflow: hidden;
    box-shadow: 0 0 42px rgb(255 255 255 / 16%), 0 0 8px rgb(255 255 255 / 28%);
  }
  .mark img {
    width: 352px;
    height: 352px;
    max-width: none;
    margin: -82px 0 0 -82px;
  }
  h1 {
    margin: 28px 0 0;
    font-size: 40px;
    font-weight: 560;
    letter-spacing: -0.03em;
    text-shadow: 0 0 28px rgb(255 255 255 / 22%);
  }
  .track {
    width: 228px;
    height: 4px;
    margin-top: 26px;
    border-radius: 999px;
    background: rgb(255 255 255 / 14%);
    overflow: hidden;
  }
  .fill {
    height: 100%;
    width: 46%;
    border-radius: inherit;
    background: linear-gradient(90deg, rgb(255 255 255 / 55%), #fff);
    box-shadow: 0 0 12px rgb(255 255 255 / 75%);
    animation: fill 1.8s ease-in-out infinite alternate;
  }
  .status {
    margin: 16px 0 0;
    font-size: 13px;
    color: #8d8d92;
  }
  @keyframes fill { from { width: 18%; } to { width: 78%; } }
  @media (prefers-reduced-motion: reduce) {
    .fill { animation: none; width: 46%; }
  }
</style>
</head>
<body>
  <svg class="waves" viewBox="0 0 1200 800" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <filter id="soft" x="-30%" y="-30%" width="160%" height="160%">
        <feGaussianBlur stdDeviation="7"/>
      </filter>
    </defs>
    <g fill="none" stroke-linecap="round" filter="url(#soft)">
      <path d="M-90 30 C 150 0, 240 150, 70 270" stroke="rgb(255 255 255 / 24%)" stroke-width="26"/>
      <path d="M-70 130 C 190 80, 300 230, 80 360" stroke="rgb(255 255 255 / 12%)" stroke-width="18"/>
      <path d="M1020 -30 C 960 90, 1140 170, 1320 70" stroke="rgb(255 255 255 / 18%)" stroke-width="22"/>
      <path d="M900 560 C 1060 650, 1180 760, 1360 680" stroke="rgb(255 255 255 / 16%)" stroke-width="28"/>
      <path d="M820 680 C 1000 790, 1160 860, 1320 780" stroke="rgb(255 255 255 / 10%)" stroke-width="18"/>
      <path d="M-50 640 C 90 720, 170 820, 20 920" stroke="rgb(255 255 255 / 12%)" stroke-width="20"/>
    </g>
  </svg>
  <main class="stage">
    <div class="mark"><img src="${props.logoDataUrl}" alt=""></div>
    <h1>Agent Center</h1>
    <div class="track" role="progressbar" aria-label="Initializing"><div class="fill"></div></div>
    <p class="status">Initializing...</p>
  </main>
</body>
</html>`,
  }
}
