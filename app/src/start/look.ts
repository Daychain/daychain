// Looking whether a maker of models works. The factory knows it from a while ago, and nothing tells of a change. So it is
// asked anew where somebody waits for it: after signing in, and after putting something on the computer of the factory.

import { useCallback, useEffect } from "react"
import type { Output } from "../../../api/operations"
import { useCalls, useChange } from "../calls"
import { useWhy } from "./Shape"

/** The three lists that say together what can work. */
export const PAGE = { limit: 200 }
const LISTS = ["accounts.list", "models.list", "providers.list"] as const
const LOOK_MS = 3_000

/** Asks for the three lists again. With `on` it goes on asking. */
export function useFresh(on: boolean): () => void {
  const { reads } = useCalls()
  const look = useCallback(() => LISTS.forEach((name) => reads.look(name, PAGE)), [reads])
  useEffect(() => {
    if (!on) return
    const timer = setInterval(look, LOOK_MS)
    return () => clearInterval(timer)
  }, [on, look])
  return look
}

/** Asks the factory to look at one of them at this moment. */
export function useLook(name: string): { busy: boolean; found: Output<"providers.test"> | null; why: ReturnType<typeof useWhy>; go: () => void } {
  const test = useChange("providers.test")
  const again = useFresh(false)
  return { busy: test.busy, found: test.now.is === "done" ? test.now.data : null, why: useWhy(test.now), go: () => void test.send({ name }, { says: "your question to it" }).then(again) }
}
