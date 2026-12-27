// A list or a fact that could not be read. It never looks like an empty one.

import { useName } from "../ask/name"
import { useCalls, useStatus, type Got } from "../calls"
import { troubleOf } from "../start/trouble"
import { Loading } from "../ui/Loading"
import { LastHeard, TroubleCard } from "../ui/Trouble"

type Props<T> = {
  of: Got<T>
  /** "The record": the beginning of "The record could not be read". */
  what: string
  /** What is true all the same. */
  holds?: string
  children: (data: T) => React.ReactNode
}
export function Read<T>({ of: got, what, holds = "Everything goes on as before.", children }: Props<T>) {
  const { reads } = useCalls()
  const name = useName()
  const { is } = useStatus()
  if (got.is === "loading") return <Loading shape="list" what={what} />
  if (got.is === "failed") return <TroubleCard inside title={`${what} could not be read`} {...troubleOf(got.why, name, holds)} onRetry={() => reads.again()} />
  return (
    <>
      {/* When the whole factory does not answer, the line above the page says it once for everything. */}
      {got.is === "old" && is !== "away" ? <LastHeard at={got.at} /> : null}
      {children(got.data)}
    </>
  )
}
