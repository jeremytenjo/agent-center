import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

import { agentCenterApiPlugin } from './src/server/agentCenterApi'
import { resolveServerRoot } from './src/server/resolveServerRoot/resolveServerRoot'
import { terminalPlugin } from './src/server/terminalPlugin/terminalPlugin'

const integrationDirectory = dirname(fileURLToPath(import.meta.url))

export default defineConfig(async () => {
  const { root: repositoryRoot } = await resolveServerRoot({
    integrationDirectory,
    ...(process.env.FM_ROOT ? { configured: process.env.FM_ROOT } : {}),
  })
  return {
    plugins: [
      react(),
      tailwindcss(),
      agentCenterApiPlugin({ root: repositoryRoot }),
      terminalPlugin({ root: repositoryRoot }),
    ],
    server: {
      host: '127.0.0.1',
      port: 5174,
    },
    preview: {
      host: '127.0.0.1',
      port: 5174,
    },
    resolve: {
      alias: {
        '@feature-manager': resolve(integrationDirectory, 'src'),
      },
    },
    build: {
      outDir: 'dist',
      sourcemap: true,
    },
  }
})
