// The page with every goal and every task, as the frame knows it.

import { IconListCheck } from "@tabler/icons-react"
import { lazy } from "react"
import { registerTab } from "../tabs"
import { Icon } from "../ui/Icon"

registerTab({
  kind: "work",
  where: "conversation",
  whole: true,
  calls: true,
  shape: "page",
  title: () => "Work",
  Lead: () => <Icon of={IconListCheck} size={14} />,
  page: { does: "Every goal and every task, of every factory.", Icon: IconListCheck, column: 2, find: "goals tasks list board all stuck" },
  View: lazy(() => import("./Work").then((all) => ({ default: all.Work }))),
})
