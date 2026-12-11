import { Component, type ReactNode } from "react"

/** Keeps one section's render error from blanking the page: logs it and says which section failed. */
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
      <div role="alert" className="rounded-xl border border-dashed px-4 py-6 text-center text-[13px] text-muted-foreground">
        {this.props.name} could not be drawn. The browser console has the error; reload to try again.
      </div>
    )
  }
}
