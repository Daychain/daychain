// The way to a new project as the frame knows it: a page of its own, and the same over the whole window for a factory that
// has nothing yet.

import { IconFolderPlus } from "@tabler/icons-react"
import { lazy } from "react"
import { registerOver } from "../slots"
import { registerTab } from "../tabs"
import { Icon } from "../ui/Icon"
import { Gate } from "./Gate"
import { OneAsk } from "./OneAsk"

registerTab({
  kind: "start",
  where: "conversation",
  whole: true,
  calls: true,
  shape: "page",
  title: () => "A new project",
  Lead: () => <Icon of={IconFolderPlus} size={14} />,
  page: { does: "From a folder, an address or nothing to the first goal, step by step.", Icon: IconFolderPlus, find: "add project new folder begin setup first start welcome" },
  View: lazy(() => import("./Start").then((all) => ({ default: all.Start }))),
})

registerOver(Gate)
registerOver(OneAsk)
