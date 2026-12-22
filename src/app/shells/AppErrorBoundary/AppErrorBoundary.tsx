import { Component, type ErrorInfo, type ReactNode } from 'react'

import { Button } from '@agent-center/components/ui/button'

type State = { error: Error | null }

const CHUNK_RELOAD_KEY = 'ac:chunk-reload-at'

const isChunkLoadError = (error: Error): boolean =>
  /Failed to fetch dynamically imported module|Importing a module script failed|Loading chunk|not a valid JavaScript MIME type for module script/i.test(
    error.message,
  )

/**
 * Catches lazy-chunk load errors (e.g. after a rebuild changes chunk hashes)
 * and unexpected render errors so navigation never leaves a blank screen.
 */
export class AppErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('App render error:', error, info)
    if (isChunkLoadError(error)) {
      const last = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) ?? '0')
      if (Date.now() - last > 10_000) {
        sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()))
        window.location.reload()
      }
    }
  }

  render(): ReactNode {
    if (!this.state.error) return this.props.children
    return (
      <div className='flex h-full min-h-screen flex-col items-center justify-center gap-3 bg-background p-6 text-center text-foreground'>
        <p className='text-base font-medium'>This page could not be loaded</p>
        <p className='max-w-md text-sm text-muted-foreground'>
          {this.state.error.message}
        </p>
        <Button onClick={() => window.location.reload()}>Reload</Button>
      </div>
    )
  }
}
