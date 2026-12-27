// What "Every operation" adds to the app: an action at every place where actions stand, a window over the app, and a page with
// an address of its own. The catalogue comes with the first of them that somebody opens.

import { IconBolt } from "@tabler/icons-react"
import { lazy } from "react"
import { registerActions } from "../actions"
import { registerOver } from "../slots"
import { registerTab } from "../tabs"
import { Icon } from "../ui/Icon"
import { openEvery } from "./open"
import { Over } from "./Over"

registerTab({
  kind: "every",
  where: "conversation",
  whole: true,
  calls: true,
  shape: "list",
  title: () => "Every operation",
  Lead: () => <Icon of={IconBolt} size={14} />,
  page: { does: "Everything the factory can do, each with a form of its own.", Icon: IconBolt, find: "operations commands api tools forms all everything" },
  View: lazy(() => import("./Every").then((all) => ({ default: all.EveryPage }))),
})

registerActions([
  { id: "every.open", name: "Do anything", does: "Every operation of the factory, with a form for each.", group: "App", find: "operation command form everything all api tool", on: "app", who: "viewer", calls: null, run: () => openEvery() },
])

registerOver(Over)
