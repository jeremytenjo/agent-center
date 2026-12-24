import type { BuildOptions } from 'esbuild'

/**
 * How the desktop host is bundled into `desktop/.build`: the main process, the
 * preload scripts, the notification worker, and the browser and handoff MCP
 * servers agents start. `desktop/start.ts` watches with it and the end-to-end tests build with it.
 */
export function desktopBuildOptions(): { options: BuildOptions } {
  return {
    options: {
      entryPoints: {
        main: 'desktop/main.ts',
        preload: 'desktop/preload.ts',
        projectWheelPreload: 'desktop/projectWheel/projectWheelPreload.ts',
        notificationWorker: 'desktop/notifications/notificationWorker.ts',
        browserMcp: 'src/mcp/browserServer.ts',
        handoffMcp: 'src/mcp/handoffServer.ts',
        gmailMcp: 'src/mcp/gmailServer.ts',
        hqMcp: 'src/mcp/hqServer.ts',
        guideMcp: 'src/mcp/guideServer.ts',
      },
      outdir: 'desktop/.build',
      outExtension: { '.js': '.cjs' },
      bundle: true,
      platform: 'node',
      format: 'cjs',
      external: ['electron', 'esbuild'],
    },
  }
}
