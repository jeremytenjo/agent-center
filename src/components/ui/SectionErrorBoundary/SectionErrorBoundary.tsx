import { Component, type ErrorInfo, type ReactNode } from 'react'
import { Alert, AlertDescription, AlertTitle } from '../alert'
import { Button } from '../button'

type Props = {
  /** What the section shows, in sentence case: "Planned schedule", "Post editor". */
  label: string
  children: ReactNode
  /** Changing this value clears a caught error, for example when another item opens. */
  resetKey?: unknown
}

type State = { error: Error | null }

/**
 * Keeps one section's render error inside that section. The rest of the page
 * stays usable and the section shows what failed with a way to retry, instead
 * of the whole page going blank. `AppErrorBoundary` remains the last resort.
 */
export class SectionErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(`${this.props.label} failed to render:`, error, info)
  }

  componentDidUpdate(previous: Props): void {
    if (this.state.error && previous.resetKey !== this.props.resetKey)
      this.setState({ error: null })
  }

  render(): ReactNode {
    if (!this.state.error) return this.props.children
    return (
      <Alert variant='destructive' role='alert' className='m-3 w-auto'>
        <AlertTitle>{this.props.label} could not be shown</AlertTitle>
        <AlertDescription className='flex flex-col items-start gap-2'>
          <p className='text-pretty'>{this.state.error.message}</p>
          <Button
            size='sm'
            variant='outline'
            onClick={() => this.setState({ error: null })}
          >
            Try again
          </Button>
        </AlertDescription>
      </Alert>
    )
  }
}
