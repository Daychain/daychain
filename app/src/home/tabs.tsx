// Home as the frame knows it: a page of all factories, the first line of the column.

import { IconHome } from "@tabler/icons-react"
import { registerTab } from "../tabs"
import { Icon } from "../ui/Icon"
import { soon } from "../soon"

registerTab({
  kind: "home",
  where: "conversation",
  whole: true,
  calls: true,
  shape: "page",
  title: () => "Home",
  Lead: () => <Icon of={IconHome} size={14} />,
  page: { does: "What waits for you, what is new, and what does not go well.", Icon: IconHome, column: 1, find: "start inbox waits today" },
  View: soon(() => import("./Home").then(({ Home }) => Home), { shape: "page", what: "Home" }),
})
