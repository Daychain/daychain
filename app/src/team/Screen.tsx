import { useState } from "react"
import type { Id } from "@protocol"
import { NotRead } from "../goal/Reading"
import { Button } from "../ui/Button"
import { Fold } from "../ui/Facts"
import { Loading } from "../ui/Loading"
import { Window } from "../ui/Window"
import { Late } from "./Late"
import { useLook, useScreen } from "./look"
import { shown } from "./plain"

const PICTURE_MS = 1_500
const PAGE_MS = 3_000

/** The address of a page without what stands behind it: that can be long, and nobody has to read it. */
function whereOf(url: string): string {
  try {
    const { host, pathname } = new URL(url)
    return shown(`${host}${pathname === "/" ? "" : pathname}`)
  } catch {
    return shown(url)
  }
}

type Props = {
  project: Id
  attempt: number
  who: string
  /** The page that is open is told here. */
  browser: boolean
  onTerminal?: () => void
}

/** What a colleague sees on the screen of the closed computer, as a picture that is always the latest. */
export function Screen({ project, attempt, who, browser, onTerminal }: Props) {
  const look = useScreen({ project, attempt }, PICTURE_MS)
  const page = useLook("agents.browser", browser ? { project, attempt } : null, PAGE_MS)
  const [large, setLarge] = useState(false)
  if (look.is === "loading") return <Loading shape="page" what="The screen" />
  if (look.is === "none")
    return (
      <div className="mate-none">
        <p>No window is open now.{onTerminal ? ` ${who} works without one.` : ""}</p>
        {onTerminal ? <Button onPress={onTerminal}>Look at the terminal</Button> : null}
      </div>
    )
  if (look.is === "failed" || !look.data) return <NotRead why={look.why!} what="The screen" works="The story of the work, and the work itself." inside />
  const title = shown(page.data?.title ?? "")
  const where = page.data?.url ? whereOf(page.data.url) : ""
  const printed = shown(page.data?.console ?? "").trim()
  const says = title || where || `What ${who} sees`
  const picture = <img src={look.data} alt={`The screen of ${who}: ${says}`} draggable={false} />
  return (
    <div className="mate-screen">
      {look.is === "late" ? <Late at={look.at} /> : null}
      <p className="mate-screen-says">
        {says}
        {title && where ? <span>{where}</span> : null}
      </p>
      <button type="button" className="mate-picture" aria-label={`Show the screen of ${who} large`} onClick={() => setLarge(true)}>
        {picture}
      </button>
      {printed ? (
        <Fold name="What the page printed">
          <pre className="mate-printed" tabIndex={0}>
            {printed.slice(-6_000)}
          </pre>
        </Fold>
      ) : null}
      <Window open={large} onClose={() => setLarge(false)} title={says}>
        <div className="mate-large">{picture}</div>
      </Window>
    </div>
  )
}
