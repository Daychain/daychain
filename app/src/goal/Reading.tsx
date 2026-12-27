import type { ReactNode } from "react"
import { useName } from "../ask/name"
import { NeedsYes } from "../ask/NeedsYes"
import { detailsOf, fateOf, useCalls, wordsOf, type Going, type Got, type Problem } from "../calls"
import { LastHeard, TroubleCard } from "../ui/Trouble"
import { Loading } from "../ui/Loading"
import { Empty } from "../ui/Empty"
import "../styles/goal.css"

type TroubleProps = {
  why: Problem
  /** What could not be loaded: "The plan". */
  what: string
  works: ReactNode
  /** What the person must not think meanwhile. */
  until?: string
  inside?: boolean
}

/** What is not there at all. Everything else could only not be read, and nobody may take the one for the other. */
export const isGone = (why: Problem): boolean => why.code === "not-found" || why.code === "gone"
/** Only here the person has something to do. Everything else we try again ourselves. */
const YOURS = new Set(["role", "signed-out", "protocol"])

/** Why something of a goal is not there, with what still works. */
export function NotRead({ why, what, works, until, inside }: TroubleProps) {
  const calls = useCalls()
  const factory = useName()
  if (isGone(why)) return <Empty title="This is not there any more">It was taken away, or the address is not right.</Empty>
  const said = wordsOf(why, factory)
  const yours = YOURS.has(why.code)
  return (
    <TroubleCard
      title={`${what} could not be loaded`}
      works={works}
      we={[said.what, yours ? "" : said.now || "We ask again as soon as the factory says something new.", until].filter(Boolean).join(" ")}
      you={yours ? said.now : "Nothing. Or try it now."}
      onRetry={calls.tryNow}
      details={detailsOf(why)}
      inside={inside}
    />
  )
}

type Props<T> = Omit<TroubleProps, "why"> & {
  got: Got<T>
  shape: Parameters<typeof Loading>[0]["shape"]
  children: (data: T) => ReactNode
}

/** Something that was asked for, in the state it is in: the shape of it, it, how it was at last, or what does not work. */
export function Reading<T>({ got, shape, children, ...trouble }: Props<T>) {
  if (got.is === "loading") return <Loading shape={shape} what={trouble.what} />
  if (got.is === "failed") return <NotRead why={got.why} {...trouble} />
  return (
    <>
      {got.is === "old" ? <LastHeard at={got.at} /> : null}
      {children(got.data)}
    </>
  )
}

/**
 * What became of something that was sent, beside the place it was sent from. While all is well it says nothing: then the
 * thing itself has changed. `says` is what it is to the person: "your message".
 */
export function Outcome({ of: now, says }: { of: Going<unknown>; says: string }) {
  const factory = useName()
  if (now.is === "asks") return <NeedsYes ask={now.ask} />
  const said =
    now.is === "unsure"
      ? fateOf({ says, is: "looking" })
      : now.is === "works"
        ? { what: "It is being done.", now: "You can go on meanwhile." }
        : now.is === "no" || now.is === "lost"
          ? wordsOf(now.why, factory)
          : null
  if (!said) return null
  const bad = now.is === "no" || now.is === "lost"
  return (
    <p className="goal-outcome" role={bad ? "alert" : "status"} data-bad={bad || undefined}>
      {said.what} {said.now}
    </p>
  )
}
