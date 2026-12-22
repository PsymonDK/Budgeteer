import { Component, type ErrorInfo, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { TriangleAlert } from 'lucide-react'

// Browsers word a failed page download differently (Chrome, Firefox, Safari)
const DOWNLOAD_ERROR = /dynamically imported module|importing a module script|unable to preload/i

interface BoundaryProps {
  children: ReactNode
  /** The error screen clears when this changes. */
  resetKey?: string
}

/** Shows a message with a way on instead of a blank screen when a page crashes or can't be downloaded. */
export class ErrorBoundary extends Component<BoundaryProps, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Page crashed:', error, info.componentStack)
  }

  componentDidUpdate(previous: BoundaryProps) {
    if (this.state.error && previous.resetKey !== this.props.resetKey) this.setState({ error: null })
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    const download = DOWNLOAD_ERROR.test(error.message)
    return (
      <div role="alert" className="flex flex-col items-center justify-center px-6 py-20 text-center">
        <TriangleAlert size={40} strokeWidth={1.25} className="mb-4 text-red-400" aria-hidden="true" />
        <h1 className="font-display text-3xl text-gray-100 mb-2">{download ? "This page couldn't be downloaded" : 'Something went wrong on this page'}</h1>
        <p className="mb-6 max-w-md text-sm text-gray-400">
          {download
            ? 'Budgeteer may have been updated, or the connection dropped. Reload to get the current version.'
            : 'Your saved data is not affected. Reload to try again, or pick another page.'}
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="bg-amber-400 text-gray-950 font-semibold px-6 py-2.5 rounded-lg hover:bg-amber-300 transition-colors"
        >
          Reload
        </button>
      </div>
    )
  }
}

/** Error boundary for one route: the menus stay usable, and moving to another page clears it. */
export function RouteErrorBoundary({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  return <ErrorBoundary resetKey={pathname}>{children}</ErrorBoundary>
}
