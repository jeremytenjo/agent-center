import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { playwright } from '@vitest/browser-playwright'
import { defineConfig } from 'vitest/config'

/**
 * Component tests that run in a real browser (Chromium through Playwright),
 * for behavior static markup cannot show: clicks, focus, keyboard, styles,
 * and hooks talking to browser APIs. Unit tests stay on `node:test`
 * (`npm run test`); this config is only for `tests/browser`. It does not load
 * `vite.config.ts`, which starts the Agent Center API server.
 */
// React ships `act` only in its development build, and vitest-browser-react's
// `render` waits on `act`. Vite picks React's build from NODE_ENV, which it
// reads after loading this file, so a shell with NODE_ENV=production would
// otherwise serve the production build and every render would look empty.
process.env.NODE_ENV = 'test'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  optimizeDeps: {
    include: [
      'pdfjs-dist/legacy/build/pdf.mjs',
      'mammoth',
      'react-dom/client',
      '@dnd-kit/react',
      '@dnd-kit/react/sortable',
      '@dnd-kit/dom',
      '@dnd-kit/helpers',
      '@dnd-kit/collision',
    ],
  },
  test: {
    include: ['tests/browser/**/*.browser.test.tsx'],
    setupFiles: ['./tests/browser/setup.ts'],
    browser: {
      enabled: true,
      provider: playwright(),
      headless: true,
      instances: [{ browser: 'chromium' }],
      viewport: { width: 1280, height: 800 },
    },
  },
})
