// What is wrong, as the frame knows it: the one line under the top bar, and the page it leads to.

import { IconAlertTriangle } from "@tabler/icons-react"
import { lazy, useMemo } from "react"
import { activeTab } from "../bench/tree"
import { useFactory } from "../here"
import { goPage } from "../rooms"
import { fillSlot } from "../slots"
import { soon } from "../soon"
import { useStore } from "../store"
import { registerTab } from "../tabs"
import { pageIn, waysOf } from "./ways"

registerTab({
  kind: "trouble",
  where: "conversation",
  whole: true,
  calls: true,
  shape: "list",
  title: () => "What is wrong",
  page: { does: "What does not work at this factory, what is done about it, and what you can do.", Icon: IconAlertTriangle, find: "trouble error broken problem failed help down" },
  View: lazy(() => import("./Wrong").then((all) => ({ default: all.Wrong }))),
})

/** Its words have to be here before the factory stops to answer: from then on nothing can be fetched. */
const BarLine = soon(() => import("./BarLine").then((all) => all.BarLine), null, "early")

fillSlot("line", function LineOfFactory() {
  const factory = useFactory()
  const signedIn = useStore(factory.login, ({ token }) => token !== null)
  const front = useStore(factory.bench.store, () => activeTab(factory.bench.activePane())?.id ?? "")
  const ways = useMemo(() => waysOf(factory), [factory])
  // Who is not signed in has the page for that in front, and it says the same.
  return signedIn ? <BarLine ways={ways} onAll={() => goPage(factory, "trouble")} on={front === "trouble" ? "trouble" : pageIn(front)} /> : null
})
