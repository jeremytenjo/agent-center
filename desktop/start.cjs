const { spawn } = require('node:child_process')
const electron = require('electron')
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
const child = spawn(electron, ['.'], { cwd: require('node:path').resolve(__dirname, '..'), stdio: 'inherit', env })
child.on('exit', (code) => { process.exitCode = code ?? 1 })
