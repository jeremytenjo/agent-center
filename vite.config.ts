import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

import { agentCenterApiPlugin } from './src/server/agentCenterApi'

const integrationDirectory = dirname(fileURLToPath(import.meta.url))
const repositoryRoot = process.env.FM_ROOT
  ? resolve(process.env.FM_ROOT)
  : integrationDirectory

export default defineConfig({
  plugins: [react(), tailwindcss(), agentCenterApiPlugin({ root: repositoryRoot })],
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
})
