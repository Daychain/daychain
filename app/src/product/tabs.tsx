// What customers have, as the frame knows it: the page Live with its place in the column, going live beside a goal, and the
// version of Daychain itself with the copies of everything.

import { IconRocket, IconVersions, IconWorld } from "@tabler/icons-react"
import { lazy } from "react"
import { registerActions } from "../actions"
import { isName } from "../calls/line"
import { goPage } from "../rooms"
import { registerTab } from "../tabs"
import { Icon } from "../ui/Icon"
import { Sign } from "./Sign"

registerTab({
  kind: "live",
  where: "conversation",
  whole: true,
  calls: true,
  shape: "page",
  title: () => "Live",
  Lead: () => <Icon of={IconWorld} size={14} />,
  page: { does: "What your customers have now, whether it is well, and what waits to go live.", Icon: IconWorld, column: 3, find: "website online production deploy release version publish customers domain address hosting server logs go back roll back put live", End: Sign },
  View: lazy(() => import("./ProductTab").then((all) => ({ default: all.ProductTab }))),
})

registerTab({
  kind: "going-live",
  where: "pane",
  takes: ["result", "list"],
  calls: true,
  shape: "page",
  title: () => "Going live",
  Lead: () => <Icon of={IconRocket} size={14} />,
  View: lazy(() => import("./Going").then((all) => ({ default: all.Going }))),
})

registerTab({
  kind: "version",
  where: "conversation",
  whole: true,
  calls: true,
  shape: "page",
  title: () => "Version and copies",
  Lead: () => <Icon of={IconVersions} size={14} />,
  page: { does: "What is new in Daychain, going back, and copies of everything.", Icon: IconVersions, find: "update upgrade install newest version go back backup restore copy recovery word move another computer safety" },
  View: lazy(() => import("./Versions").then((all) => ({ default: all.Versions }))),
})

/** The catalogue has these, and not every table of the calls. Until it does there is no line for them. */
const can = (name: string) => (): boolean => isName(name)

registerActions([
  { id: "live.log", name: "What the product wrote", does: "The lines that it wrote while it ran for your customers.", group: "Do", find: "logs errors output console", on: "app", who: "member", calls: null, when: can("places.logs"), run: ({ factory }) => (factory.memory.setPick("live/part", "log"), goPage(factory, "live")) },
  { id: "live.place", name: "Addresses and where it runs", does: "The address of your website, its computer, and what it may do by itself.", group: "Do", find: "domain dns certificate https server hosting stop network", on: "app", who: "viewer", calls: null, when: can("places.list"), run: ({ factory }) => (factory.memory.setPick("live/part", "place"), goPage(factory, "live")) },
])
