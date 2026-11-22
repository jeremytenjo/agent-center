import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const integrationDirectory = dirname(fileURLToPath(import.meta.url));

/**
 * A self-contained build of the agents sidebar for hosting apps. It bundles
 * React and its styles so the host only loads a script and a stylesheet.
 */
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Libraries still read process.env at module load; the host page has no process.
  define: {
    'process.env.NODE_ENV': JSON.stringify('production'),
  },
  resolve: {
    alias: {
      '@feature-manager': resolve(integrationDirectory, 'src'),
    },
  },
  build: {
    outDir: 'dist-embed',
    emptyOutDir: true,
    cssCodeSplit: false,
    lib: {
      entry: resolve(integrationDirectory, 'src/embed/agentsSidebar.tsx'),
      name: 'AgentCenterSidebar',
      formats: ['iife'],
      fileName: () => 'agents-sidebar.js',
    },
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
        // Some dependencies read process.env while the module graph initializes.
        banner:
          'globalThis.process=globalThis.process||{env:{NODE_ENV:"production"}};',
      },
    },
  },
});
