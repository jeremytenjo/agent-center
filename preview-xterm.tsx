import { Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import './src/styles.css'

const terminal = new Terminal({ scrollback: 10000, fontSize: 13 })
terminal.open(document.getElementById('term')!)
terminal.write(Array.from({ length: 300 }, (_, index) => `line ${index + 1}\r\n`).join(''))
