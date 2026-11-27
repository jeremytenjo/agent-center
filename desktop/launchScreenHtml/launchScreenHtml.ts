/**
 * The first thing a new window shows, while its server is still starting.
 * The orb is the center of the app icon, cropped out of the rounded square.
 * `progressStartedAt` is the clock of an earlier splash. The cover seeks to
 * that time so its bar never paints behind the one it replaces.
 */
export function launchScreenHtml(props: {
  logoDataUrl: string
  progressStartedAt?: number
}): { html: string } {
  const progressStartedAt = Number.isFinite(props.progressStartedAt)
    ? Math.trunc(props.progressStartedAt!)
    : undefined
  const progressSeekScript =
    progressStartedAt === undefined
      ? ''
      : `<script>
    (function () {
      var elapsed = Math.max(0, Date.now() - ${progressStartedAt} + 50) / 1000
      document.documentElement.style.setProperty('--fill-delay', '-' + elapsed + 's')
    })()
  </script>`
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
  html { overflow: hidden; }
  body {
    margin: 0;
    background: linear-gradient(162deg, #1a1a1d 0%, #101012 34%, #080809 62%, #141416 100%);
    color: #f5f5f5;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    -webkit-app-region: drag;
    app-region: drag;
    user-select: none;
    overflow: hidden;
  }
  .atmosphere {
    position: absolute;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
    will-change: opacity;
  }
  .glass {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    overflow: hidden;
  }
  .veil {
    position: absolute;
    inset: -3%;
    background:
      radial-gradient(ellipse 50% 46% at 50% 46%, transparent 0%, rgb(0 0 0 / 28%) 80%),
      radial-gradient(ellipse 62% 48% at 0% 0%, rgb(148 148 156 / 22%), transparent 62%),
      radial-gradient(ellipse 64% 52% at 100% 100%, rgb(140 140 148 / 20%), transparent 64%),
      radial-gradient(ellipse 36% 28% at 78% 18%, rgb(70 70 76 / 28%), transparent 70%);
    animation: drift-veil 29s cubic-bezier(0.37, 0, 0.63, 1) infinite alternate;
  }
  .sheet-tl { animation: drift-sheet-tl 26s cubic-bezier(0.37, 0, 0.63, 1) infinite alternate; }
  .sheet-br { animation: drift-sheet-br 28s cubic-bezier(0.37, 0, 0.63, 1) infinite alternate; }
  .mist-tl { animation: drift-mist-tl 22s cubic-bezier(0.37, 0, 0.63, 1) infinite alternate; }
  .mist-br { animation: drift-mist-br 24s cubic-bezier(0.37, 0, 0.63, 1) infinite alternate; }
  .pool-tl { animation: drift-pool-tl 30s cubic-bezier(0.37, 0, 0.63, 1) infinite alternate; }
  .pool-br { animation: drift-pool-br 27s cubic-bezier(0.37, 0, 0.63, 1) infinite alternate; }
  .grain {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    opacity: 0.05;
    mix-blend-mode: overlay;
  }
  @keyframes drift-veil { to { transform: translate(1vw, -0.6vh); } }
  @keyframes drift-sheet-tl { to { transform: translate(1.1vw, -0.7vh); } }
  @keyframes drift-sheet-br { to { transform: translate(-0.9vw, 0.8vh); } }
  @keyframes drift-mist-tl { to { transform: translate(1.6vw, -1vh); } }
  @keyframes drift-mist-br { to { transform: translate(-1.5vw, 1.1vh); } }
  @keyframes drift-pool-tl { to { transform: translate(1.3vw, 0.5vh); } }
  @keyframes drift-pool-br { to { transform: translate(-1vw, 0.9vh); } }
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
    will-change: transform, opacity;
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
    animation-name: fill;
    animation-duration: 14s;
    animation-timing-function: cubic-bezier(0.08, 0.72, 0.18, 1);
    animation-delay: var(--fill-delay, 0s);
    animation-fill-mode: forwards;
  }
  .status {
    margin: 16px 0 0;
    font-size: 13px;
    color: #8d8d92;
  }
  @keyframes fill { from { width: 8%; } to { width: 92%; } }
  body.is-exiting { background: transparent; }
  body.is-exiting::before {
    content: "";
    position: absolute;
    inset: 0;
    z-index: 0;
    pointer-events: none;
    background: linear-gradient(162deg, #1a1a1d 0%, #101012 34%, #080809 62%, #141416 100%);
    animation: exit-fade 560ms cubic-bezier(0.4, 0, 0.2, 1) forwards;
    will-change: opacity;
  }
  body.is-exiting .atmosphere {
    animation: exit-fade 560ms cubic-bezier(0.4, 0, 0.2, 1) forwards;
  }
  body.is-exiting .veil,
  body.is-exiting .sheet-tl,
  body.is-exiting .sheet-br,
  body.is-exiting .mist-tl,
  body.is-exiting .mist-br,
  body.is-exiting .pool-tl,
  body.is-exiting .pool-br {
    animation-play-state: paused;
  }
  body.is-exiting .grain { display: none; }
  body.is-exiting h1,
  body.is-exiting .track,
  body.is-exiting .status {
    animation: exit-copy 560ms cubic-bezier(0.4, 0, 0.2, 1) forwards;
    will-change: opacity;
  }
  body.is-exiting .mark {
    animation: enter-orb 560ms linear forwards;
    -webkit-mask-image: radial-gradient(circle, #000 68%, transparent 86%);
    mask-image: radial-gradient(circle, #000 68%, transparent 86%);
  }
  @keyframes exit-fade { to { opacity: 0; } }
  @keyframes exit-copy {
    0%, 22% { opacity: 1; }
    62%, 100% { opacity: 0; }
  }
  @keyframes enter-orb {
    0% { transform: scale(1); opacity: 1; }
    16% { transform: scale(0.94); opacity: 1; }
    44% { transform: scale(1.45); opacity: 0.9; }
    72% { transform: scale(2.7); opacity: 0.28; }
    100% { transform: scale(4.2); opacity: 0; }
  }
  @media (prefers-reduced-motion: reduce) {
    .fill { animation: none; width: 46%; }
    .veil, .sheet-tl, .sheet-br, .mist-tl, .mist-br, .pool-tl, .pool-br { animation: none; }
    body.is-exiting::before,
    body.is-exiting .atmosphere { animation: exit-fade 280ms ease forwards; }
    body.is-exiting h1,
    body.is-exiting .track,
    body.is-exiting .status { animation: exit-fade 280ms ease forwards; }
    body.is-exiting .mark { animation: exit-fade 280ms ease forwards; -webkit-mask-image: none; mask-image: none; }
  }
  </style>
  ${progressSeekScript}
</head>
<body>
  <div class="atmosphere" aria-hidden="true">
    <div class="veil"></div>
    <svg class="glass" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice">
      <defs>
        <path id="lip-tl" d="M-120,320 C 80,210 250,100 540,-30"/>
        <path id="rim-tl" d="M540,-30 C 360,-160 80,20 -200,180"/>
        <path id="lip-br" d="M880,1120 C 1120,900 1320,720 1800,500"/>
        <path id="rim-br" d="M1800,500 C 1880,680 1500,900 1020,1240"/>
        <radialGradient id="pool-tl" cx="0" cy="0" r="1">
          <stop offset="0" stop-color="#d0d0d6" stop-opacity="0.22"/>
          <stop offset="1" stop-color="#d0d0d6" stop-opacity="0"/>
        </radialGradient>
        <radialGradient id="pool-br" cx="1" cy="1" r="1">
          <stop offset="0" stop-color="#cccfd4" stop-opacity="0.2"/>
          <stop offset="1" stop-color="#cccfd4" stop-opacity="0"/>
        </radialGradient>
        <linearGradient id="body-tl" gradientUnits="userSpaceOnUse" x1="160" y1="280" x2="20" y2="20">
          <stop offset="0" stop-color="#fff" stop-opacity="0.22"/>
          <stop offset="0.28" stop-color="#d5d5dc" stop-opacity="0.1"/>
          <stop offset="0.7" stop-color="#8a8a92" stop-opacity="0.03"/>
          <stop offset="1" stop-color="#000" stop-opacity="0"/>
        </linearGradient>
        <linearGradient id="body-br" gradientUnits="userSpaceOnUse" x1="1200" y1="780" x2="1500" y2="1100">
          <stop offset="0" stop-color="#fff" stop-opacity="0.2"/>
          <stop offset="0.3" stop-color="#d2d2da" stop-opacity="0.09"/>
          <stop offset="0.72" stop-color="#888890" stop-opacity="0.03"/>
          <stop offset="1" stop-color="#000" stop-opacity="0"/>
        </linearGradient>
        <linearGradient id="line-tl" gradientUnits="userSpaceOnUse" x1="-120" y1="320" x2="540" y2="-30">
          <stop offset="0" stop-color="#fff" stop-opacity="0"/>
          <stop offset="0.24" stop-color="#fff" stop-opacity="0.22"/>
          <stop offset="0.5" stop-color="#fff" stop-opacity="0.9"/>
          <stop offset="0.76" stop-color="#fff" stop-opacity="0.28"/>
          <stop offset="1" stop-color="#fff" stop-opacity="0"/>
        </linearGradient>
        <linearGradient id="line-br" gradientUnits="userSpaceOnUse" x1="880" y1="1120" x2="1800" y2="500">
          <stop offset="0" stop-color="#fff" stop-opacity="0"/>
          <stop offset="0.28" stop-color="#fff" stop-opacity="0.18"/>
          <stop offset="0.54" stop-color="#fff" stop-opacity="0.88"/>
          <stop offset="0.8" stop-color="#fff" stop-opacity="0.24"/>
          <stop offset="1" stop-color="#fff" stop-opacity="0"/>
        </linearGradient>
        <linearGradient id="haze-tl" gradientUnits="userSpaceOnUse" x1="-120" y1="320" x2="540" y2="-30">
          <stop offset="0" stop-color="#fff" stop-opacity="0"/>
          <stop offset="0.45" stop-color="#fff" stop-opacity="0.28"/>
          <stop offset="1" stop-color="#fff" stop-opacity="0"/>
        </linearGradient>
        <linearGradient id="haze-br" gradientUnits="userSpaceOnUse" x1="880" y1="1120" x2="1800" y2="500">
          <stop offset="0" stop-color="#fff" stop-opacity="0"/>
          <stop offset="0.5" stop-color="#fff" stop-opacity="0.26"/>
          <stop offset="1" stop-color="#fff" stop-opacity="0"/>
        </linearGradient>
        <linearGradient id="rim-tl-fade" gradientUnits="userSpaceOnUse" x1="-200" y1="180" x2="540" y2="-30">
          <stop offset="0" stop-color="#fff" stop-opacity="0"/>
          <stop offset="0.5" stop-color="#fff" stop-opacity="0.28"/>
          <stop offset="1" stop-color="#fff" stop-opacity="0"/>
        </linearGradient>
        <linearGradient id="rim-br-fade" gradientUnits="userSpaceOnUse" x1="1020" y1="1240" x2="1800" y2="500">
          <stop offset="0" stop-color="#fff" stop-opacity="0"/>
          <stop offset="0.5" stop-color="#fff" stop-opacity="0.22"/>
          <stop offset="1" stop-color="#fff" stop-opacity="0"/>
        </linearGradient>
        <filter id="glow" x="-60%" y="-60%" width="220%" height="220%">
          <feGaussianBlur stdDeviation="6"/>
        </filter>
        <filter id="haze" x="-100%" y="-100%" width="300%" height="300%">
          <feGaussianBlur stdDeviation="34"/>
        </filter>
        <filter id="grain" x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="2" stitchTiles="stitch"/>
          <feColorMatrix type="saturate" values="0"/>
        </filter>
      </defs>
      <g class="pool-tl"><ellipse cx="120" cy="40" rx="620" ry="420" fill="url(#pool-tl)"/></g>
      <g class="pool-br"><ellipse cx="1500" cy="980" rx="680" ry="460" fill="url(#pool-br)"/></g>
      <g class="mist-tl"><use href="#lip-tl" fill="none" stroke="url(#haze-tl)" stroke-width="22" filter="url(#haze)" stroke-linecap="round"/></g>
      <g class="sheet-tl">
        <path fill="url(#body-tl)" d="M-120,320 C 80,210 250,100 540,-30 C 360,-160 80,20 -200,180 C -170,240 -140,280 -120,320 Z"/>
        <use href="#rim-tl" fill="none" stroke="url(#rim-tl-fade)" stroke-width="1" stroke-linecap="round"/>
        <use href="#lip-tl" fill="none" stroke="url(#line-tl)" stroke-width="8" filter="url(#glow)" stroke-linecap="round"/>
        <use href="#lip-tl" fill="none" stroke="url(#line-tl)" stroke-width="1" stroke-linecap="round"/>
      </g>
      <g class="mist-br"><use href="#lip-br" fill="none" stroke="url(#haze-br)" stroke-width="24" filter="url(#haze)" stroke-linecap="round"/></g>
      <g class="sheet-br">
        <path fill="url(#body-br)" d="M880,1120 C 1120,900 1320,720 1800,500 C 1880,680 1500,900 1020,1240 C 960,1180 920,1150 880,1120 Z"/>
        <use href="#rim-br" fill="none" stroke="url(#rim-br-fade)" stroke-width="1" stroke-linecap="round"/>
        <use href="#lip-br" fill="none" stroke="url(#line-br)" stroke-width="8" filter="url(#glow)" stroke-linecap="round"/>
        <use href="#lip-br" fill="none" stroke="url(#line-br)" stroke-width="1" stroke-linecap="round"/>
      </g>
    </svg>
    <svg class="grain">
      <rect width="100%" height="100%" filter="url(#grain)"/>
    </svg>
  </div>
  <main class="stage">
    <div class="mark"><img src="${props.logoDataUrl}" alt=""></div>
    <h1>Agent Center</h1>
    <div class="track" role="progressbar" aria-label="Initializing"><div class="fill"></div></div>
    <p class="status">Initializing...</p>
  </main>
  <script>
    window.launchExit = function () {
      return new Promise(function (resolve) {
        var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        var fill = document.querySelector('.fill')
        if (fill && !reduce) {
          var track = fill.parentElement.getBoundingClientRect().width
          var ratio = track ? fill.getBoundingClientRect().width / track : 0
          if (!(ratio >= 0)) ratio = 0
          if (ratio > 1) ratio = 1
          var held = (Math.round(ratio * 1000) / 10) + '%'
          var running = fill.getAnimations()
          for (var i = 0; i < running.length; i++) {
            if (running[i].commitStyles) running[i].commitStyles()
          }
          fill.style.transition = 'none'
          fill.style.animation = 'none'
          fill.style.width = held
          for (var j = 0; j < running.length; j++) running[j].cancel()
          fill.style.width = held
        }
        requestAnimationFrame(function () {
          requestAnimationFrame(function () {
            if (fill && !reduce) {
              fill.style.transition = 'width 280ms cubic-bezier(0.22, 0.8, 0.28, 1)'
              fill.style.width = '100%'
            }
            document.body.classList.add('is-exiting')
            setTimeout(resolve, reduce ? 280 : 560)
          })
        })
      })
    }
  </script>
</body>
</html>`,
  }
}
