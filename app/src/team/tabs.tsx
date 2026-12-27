// Colleagues as the frame knows them: one at work, one by itself, one piece of its work, and all of them together.

import { IconUsersGroup } from "@tabler/icons-react"
import { lazy } from "react"
import { registerTab } from "../tabs"
import { AgentFace } from "../ui/Faces"
import { Icon } from "../ui/Icon"

registerTab({
  kind: "colleague",
  where: "conversation",
  takes: ["result", "talk"],
  calls: true,
  shape: "page",
  title: () => "Colleague",
  Lead: ({ arg }) => <AgentFace id={arg} name="" size="s" quiet />,
  View: lazy(() => import("./Colleague").then((all) => ({ default: all.Colleague }))),
})

registerTab({
  kind: "about",
  where: "conversation",
  takes: ["result", "talk"],
  calls: true,
  shape: "page",
  title: () => "About a colleague",
  Lead: ({ arg }) => <AgentFace id={arg} name="" size="s" quiet />,
  View: lazy(() => import("./About").then((all) => ({ default: all.About }))),
})

registerTab({
  kind: "try",
  where: "conversation",
  takes: ["result", "talk"],
  calls: true,
  shape: "page",
  title: () => "Work of a colleague",
  Lead: () => <Icon of={IconUsersGroup} size={14} />,
  View: lazy(() => import("./Try").then((all) => ({ default: all.Try }))),
})

registerTab({
  kind: "colleagues",
  where: "conversation",
  whole: true,
  calls: true,
  shape: "page",
  title: () => "Team",
  Lead: () => <Icon of={IconUsersGroup} size={14} />,
  page: { does: "Who is at work now, who is free, the people, and the agents of others.", Icon: IconUsersGroup, find: "team colleagues agents people guests who works follow" },
  View: lazy(() => import("./Everybody").then((all) => ({ default: all.Everybody }))),
})
