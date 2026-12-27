// The product of a goal, to be tried and pointed at. It opens beside the talk, as a tab that can be closed.

import { lazy } from "react"
import { registerActions } from "../actions"
import { registerTab } from "../tabs"
import { toTry } from "./open"

registerTab({
  kind: "goal-try",
  where: "pane",
  takes: ["result", "list"],
  calls: true,
  shape: "result",
  title: () => "Try it",
  View: lazy(() => import("./TryIt").then((all) => ({ default: all.TryIt }))),
})

registerActions([
  {
    id: "goal.try",
    name: "Try it",
    does: "The product as it is in this goal, to use it like a customer and to point at what is not right.",
    group: "Work",
    on: "goal",
    who: "viewer",
    calls: null,
    when: ({ thing }) => !!thing?.ws,
    run: ({ factory, thing }) => toTry(factory, thing!.ws!, thing!.arg),
  },
])
