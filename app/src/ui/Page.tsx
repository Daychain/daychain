import type { ReactNode } from "react"
import "../styles/page.css"

/** The room of a page inside a pane: as wide as text can be read. `wide` is for tables and lines of code. */
export function Page({ wide = false, children }: { wide?: boolean; children: ReactNode }) {
  return <div className={wide ? "page page-wide" : "page"}>{children}</div>
}

/** What a page is about, once at its top. Not in a pane that is one part of a goal: there the room has the title. */
export function PageHead({ title, says, act }: { title: ReactNode; says?: ReactNode; act?: ReactNode }) {
  return (
    <header className="page-head">
      <div className="page-words">
        <h1>{title}</h1>
        {says ? <p>{says}</p> : null}
      </div>
      {act ? <div className="page-act">{act}</div> : null}
    </header>
  )
}

/** The head of a room with several panes, for example a goal: its mark, its title, and what can be done with all of it. */
export function RoomHead({ mark, title, act }: { mark?: ReactNode; title: string; act?: ReactNode }) {
  return (
    <header className="room-head">
      {mark}
      <h1 title={title}>{title}</h1>
      {act ? <div className="page-act">{act}</div> : null}
    </header>
  )
}

/** A part of a page with a heading of its own. No line stands under the heading. */
export function Section({ title, says, act, children }: { title: string; says?: ReactNode; act?: ReactNode; children: ReactNode }) {
  return (
    <section className="section">
      <div className="section-head">
        <h2>{title}</h2>
        {says ? <span className="section-says">{says}</span> : null}
        {act ? <span className="page-act">{act}</span> : null}
      </div>
      {children}
    </section>
  )
}
