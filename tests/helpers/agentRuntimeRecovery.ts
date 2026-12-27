import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export async function waitForExit(pid: number) {
  const deadline = Date.now() + 5000
  for (;;) {
    try {
      process.kill(pid, 0)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ESRCH') return
      throw error
    }
    if (Date.now() > deadline) throw new Error(`Process ${pid} did not exit`)
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

export const fakeDsh = `#!/usr/bin/env node
process.stdin.resume()
process.stdin.on('end', () => {
  console.log(JSON.stringify({type:'session',sessionId:'test-session'}))
  console.log(JSON.stringify({type:'status',phase:'step_start'}))
  setTimeout(() => console.log(JSON.stringify({type:'final',reason:{kind:'completed'},text:'DeepSeek recovered reply'})), 1500)
})
`
export const fakeCodex = `#!/usr/bin/env node
const readline=require('node:readline')
let history={id:'test-thread',turns:[]}
readline.createInterface({input:process.stdin}).on('line', line => {
  const m=JSON.parse(line); if (!m.id) return
  const reply=result => console.log(JSON.stringify({id:m.id,result}))
  if(m.method==='initialize') reply({})
  else if(m.method==='account/read') reply({account:{type:'test'},requiresOpenaiAuth:false})
  else if(m.method==='thread/start' || m.method==='thread/resume') reply({thread:history})
  else if(m.method==='thread/read') reply({thread:history})
  else if(m.method==='turn/start') {
    history.turns.push({items:[{id:'u',type:'userMessage',content:m.params.input}]})
    reply({turn:{id:'turn-1'}})
    console.log(JSON.stringify({method:'item/agentMessage/delta',params:{delta:'working'}}))
    setTimeout(() => { history.turns[0].items.push({id:'a',type:'agentMessage',text:'Codex recovered reply'}); console.log(JSON.stringify({method:'turn/completed',params:{turn:{status:'completed'}}})) },1500)
  }
})
`
export const fakeFailingCodex = `#!/usr/bin/env node
const readline=require('node:readline')
const thread={id:'fail-thread',turns:[]}
readline.createInterface({input:process.stdin}).on('line', line => {
  const m=JSON.parse(line); if (!m.id) return
  const reply=result => console.log(JSON.stringify({id:m.id,result}))
  if(m.method==='initialize') reply({})
  else if(m.method==='account/read') reply({account:{type:'test'},requiresOpenaiAuth:false})
  else if(m.method==='thread/start' || m.method==='thread/resume') reply({thread})
  else if(m.method==='thread/read') reply({thread})
  else if(m.method==='turn/start') {
    reply({turn:{id:'turn-1'}})
    console.log(JSON.stringify({method:'turn/completed',params:{turn:{id:'turn-1',status:'failed',error:{message:'You have hit your usage limit.'}}}}))
  }
})
`
export async function waitFor(props: { check: () => Promise<boolean> }): Promise<void> {
  const deadline = Date.now() + 12000
  while (Date.now() < deadline) {
    if (await props.check()) return
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error('Timed out waiting for runtime recovery.')
}
export async function stopSupervisor(props: { root: string }): Promise<void> {
  const hash = createHash('sha256').update(props.root).digest('hex').slice(0, 24)
  const file = join(
    tmpdir(),
    `ac-runtime-${process.getuid?.() ?? 'user'}-${hash}`,
    'owner.json',
  )
  const owner = await readFile(file, 'utf8')
    .then((data) => JSON.parse(data) as { root: string; pid: number })
    .catch(() => null)
  if (owner?.root === props.root && owner.pid > 1) {
    try {
      process.kill(owner.pid, 'SIGTERM')
    } catch {
      /* Already exited. */
    }
  }
}
