import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
const root = mkdtempSync(join(tmpdir(), 'ac-ui-test-'))
const wt = join(root, '-feature')
const profile = mkdtempSync(join(tmpdir(), 'ac-ui-chrome-'))
const git = (...args) => {
  let x = spawnSync('git', args, { encoding: 'utf8' })
  if (x.status) throw Error(x.stderr)
}
git('init', '-b', 'main', root)
writeFileSync(join(root, 'example.txt'), 'main text\n')
git('-C', root, 'add', 'example.txt')
git(
  '-C',
  root,
  '-c',
  'user.name=Test',
  '-c',
  'user.email=test@example.com',
  'commit',
  '-m',
  'init',
)
git('-C', root, 'worktree', 'add', '-b', 'feature-one', wt)
writeFileSync(join(wt, 'example.txt'), 'feature text\n')
const vite = spawn(
  'node',
  [
    'node_modules/vite/bin/vite.js',
    '--host',
    '127.0.0.1',
    '--port',
    '5188',
    '--strictPort',
  ],
  { cwd: process.cwd(), env: { ...process.env, AC_ROOT: root }, stdio: 'ignore' },
)
const chrome = spawn(
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    '--remote-debugging-port=9338',
    `--user-data-dir=${profile}`,
    'about:blank',
  ],
  { stdio: 'ignore' },
)
const pause = (ms) => new Promise((r) => setTimeout(r, ms))
let ws
try {
  let pages
  for (let i = 0; i < 80; i++) {
    try {
      pages = await fetch('http://127.0.0.1:9338/json').then((r) => r.json())
      if (pages.length) break
    } catch {}
    await pause(100)
  }
  if (!pages?.length) throw Error('Chrome not ready')
  ws = new WebSocket(pages[0].webSocketDebuggerUrl)
  await new Promise((r, j) => {
    ws.onopen = r
    ws.onerror = j
  })
  let seq = 0
  const pending = new Map()
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data)
    if (m.id && pending.has(m.id)) {
      const [r, j] = pending.get(m.id)
      pending.delete(m.id)
      m.error ? j(Error(m.error.message)) : r(m.result)
    }
  }
  const call = (method, params = {}) =>
    new Promise((r, j) => {
      const id = ++seq
      pending.set(id, [r, j])
      ws.send(JSON.stringify({ id, method, params }))
    })
  const evaluate = async (expression) => {
    let x = await call('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    })
    if (x.exceptionDetails) throw Error(JSON.stringify(x.exceptionDetails))
    return x.result.value
  }
  await call('Page.enable')
  await call('Runtime.enable')
  await call('Page.addScriptToEvaluateOnNewDocument', {
    source: `(()=>{const n=()=>{};const d={isMac:true,isAlwaysOnTop:async()=>false,listProjects:async()=>({projects:[]}),loadLayout:async()=>null,saveLayout:async()=>{},createPreview:async()=>{},removePreview:n,setPreviewBounds:n,onPreviewState:()=>n,onPreviewMetadata:()=>n}; window.agentCenterDesktop=new Proxy(d,{get:(o,k)=>k in o?o[k]:String(k).startsWith('on')?()=>n:n});})()`,
  })
  await call('Page.navigate', { url: 'http://127.0.0.1:5188/#/workspace' })
  for (let i = 0; i < 150; i++) {
    if (
      await evaluate(`Boolean(document.querySelector('[data-tab-panel-id=\"files\"]'))`)
    )
      break
    await pause(200)
  }
  const rect = await evaluate(
    `(()=>{const r=document.querySelector('[data-tab-panel-id=\"files\"]').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`,
  )
  await call('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    button: 'left',
    clickCount: 1,
    ...rect,
  })
  await call('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    button: 'left',
    clickCount: 1,
    ...rect,
  })
  await pause(600)
  await evaluate(
    `[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='example.txt').click()`,
  )
  await pause(1200)
  let content = await evaluate(`document.querySelector('.cm-content')?.innerText`)
  if (!content?.includes('main text')) throw Error('Main file did not load: ' + content)
  await evaluate(`document.querySelector('.cm-content').focus()`)
  await call('Input.insertText', { text: 'UNSAVED-DRAFT' })
  await pause(300)
  const draft = await evaluate(`document.querySelector('.cm-content')?.innerText`)
  if (!draft.includes('UNSAVED-DRAFT')) throw Error('Draft edit failed')
  console.log(
    'BEFORE',
    await evaluate(
      `document.querySelector('[data-tab-panel-id="files"]')?.getAttribute('aria-selected')`,
    ),
  )
  const id = await evaluate(
    `fetch('/api/project/workspaces').then(r=>r.json()).then(x=>x.workspaces.find(w=>!w.main).id)`,
  )
  await evaluate(
    `import('/src/lib/workspaceScope/workspaceScope.ts').then(m=>m.setActiveWorkspaceId(${JSON.stringify(id)}))`,
  )
  await pause(1400)
  const stored = await evaluate(
    `[...document.querySelectorAll('.cm-content')].some(x=>x.innerText.includes('UNSAVED-DRAFT'))`,
  )
  if (!stored) throw Error('Unsaved editor was unmounted on switch')
  await evaluate(
    `import('/src/lib/workspaceScope/workspaceScope.ts').then(m=>m.setActiveWorkspaceId('main'))`,
  )
  await pause(1200)
  const returned = await evaluate(
    `[...document.querySelectorAll('.cm-content')].find(x=>x.getClientRects().length)?.innerText`,
  )
  if (!returned?.includes('UNSAVED-DRAFT'))
    throw Error('Unsaved editor was not restored: ' + returned)
  const filesSelected = await evaluate(
    `document.querySelector('[data-tab-panel-id="files"]')?.getAttribute('aria-selected')`,
  )
  if (filesSelected !== 'true')
    throw Error(
      'Project panel layout changed: ' +
        JSON.stringify(
          await evaluate(
            `[...document.querySelectorAll("[role=tab]")].map(x=>[x.getAttribute("data-tab-panel-id"),x.getAttribute("aria-selected")])`,
          ),
        ),
    )
  console.log(
    'PASS: unsaved editor survives workspace switch; project panel selection remains',
  )
} finally {
  ws?.close()
  chrome.kill('SIGTERM')
  vite.kill('SIGTERM')
  await pause(800)
  rmSync(root, { recursive: true, force: true })
  rmSync(profile, { recursive: true, force: true })
}
