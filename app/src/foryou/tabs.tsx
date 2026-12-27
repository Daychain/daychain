// "For you" as the frame knows it: a page of all factories. It has no line in the column: Home leads here, and so does the box.

import { IconInbox } from "@tabler/icons-react"
import { soon } from "../soon"
import { registerTab } from "../tabs"
import { Icon } from "../ui/Icon"

registerTab({
  kind: "foryou",
  where: "conversation",
  whole: true,
  calls: true,
  shape: "page",
  title: () => "For you",
  Lead: () => <Icon of={IconInbox} size={14} />,
  page: { does: "What waits for you, what you answered and said, and what was decided without you.", Icon: IconInbox, find: "inbox answers questions decisions notices history wishes" },
  View: soon(() => import("./ForYou").then(({ ForYou }) => ForYou), { shape: "page", what: "For you" }),
})
