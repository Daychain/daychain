// The values of the settings are read once for the whole page. Until they are here, and when they do not come, this stands
// in the place of the rows: a row without its value would look like one that is not set.

import type { ReactNode } from "react"
import { useName } from "../ask/name"
import { useCalls, useStatus } from "../calls"
import { troubleOf } from "../start/trouble"
import { Loading } from "../ui/Loading"
import { LastHeard, TroubleCard } from "../ui/Trouble"
import { useAround } from "./around"

export function Values({ children }: { children: ReactNode }) {
  const { reads } = useCalls()
  const name = useName()
  const { is } = useStatus()
  const around = useAround()
  if (around.is === "failed" && around.why) return <TroubleCard inside title="What is set could not be read" {...troubleOf(around.why, name, "Everything goes on with the settings it has.")} onRetry={() => reads.again()} />
  if (around.is === "reading" && !around.told.size) return <Loading shape="list" what="What is set" />
  return (
    <>
      {around.is === "old" && is !== "away" ? <LastHeard at={around.at} /> : null}
      {children}
    </>
  )
}
