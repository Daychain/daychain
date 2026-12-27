import { Component, type ErrorInfo, type ReactNode } from "react"

type Props = {
  children: ReactNode
  /** What is being shown, for example the tab. When it changes, a view that failed is tried again. */
  view?: string
  /** The outermost boundary: there is nothing around it to keep working, so it offers to load the app again. */
  whole?: boolean
  /** What to call the part that could not be shown. */
  name?: string
  /** What still works, in place of the part. */
  instead?: ReactNode
  /** Takes away what may have caused it. True when it is worth drawing once more. */
  mend?: () => boolean
}

type State = { failed: boolean; view: string | undefined }

/**
 * Keeps one view that cannot be drawn from taking the rest of the app with it. Records from the
 * engine are not trusted, and a value nobody expected must cost one tab, not the window.
 * A class because React offers this only to classes.
 */
export class ErrorBoundary extends Component<Props, State> {
  override state: State = { failed: false, view: this.props.view }

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true }
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    return props.view === state.view ? null : { failed: false, view: props.view }
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("A view could not be shown.", error, info.componentStack)
    if (this.props.mend?.()) this.setState({ failed: false })
  }

  override render() {
    if (!this.state.failed) return this.props.children
    const { whole, name = "This view", instead } = this.props
    const line = (
      <p className={whole ? "error-line error-whole" : "error-line"} role="alert">
        <span>{whole ? "Daychain could not show this window." : `${name} could not be shown.`}</span>
        <button type="button" className="text-button" onClick={() => (whole ? location.reload() : this.setState({ failed: false }))}>
          {whole ? "Load it again" : "Try again"}
        </button>
      </p>
    )
    return instead ? (
      <>
        {line}
        {instead}
      </>
    ) : (
      line
    )
  }
}
