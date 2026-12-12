import { Component, type ReactNode } from "react"

/** Keeps one card's render error from blanking the page: logs it and says which card failed. */
export class SectionBoundary extends Component<{ name: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: unknown) {
    console.error(`${this.props.name} failed to render`, error)
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div role="alert" className="grid h-full min-h-24 place-items-center rounded-lg bg-card px-3 py-4 text-center text-xs text-muted-foreground ring-1 ring-foreground/10">
        {this.props.name} could not be drawn. The browser console has the error; reload to try again.
      </div>
    )
  }
}
