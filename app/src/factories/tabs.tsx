// Factories and projects as the frame knows them: two pages of all factories, and what the search and the menus offer.

import { IconBuildingFactory2, IconFolders } from "@tabler/icons-react"
import { lazy } from "react"
import { registerActions } from "../actions"
import { goPage } from "../rooms"
import { goStart } from "../start/begun"
import { registerTab } from "../tabs"
import { Icon } from "../ui/Icon"
import { adding } from "./adding"

registerTab({
  kind: "factories",
  where: "conversation",
  whole: true,
  calls: true,
  shape: "page",
  title: () => "Factories",
  Lead: () => <Icon of={IconBuildingFactory2} size={14} />,
  page: { does: "Where your factories run, how they are, and the way to one more.", Icon: IconBuildingFactory2, find: "factory server ssh computer connect add remove colour" },
  View: lazy(() => import("./List").then((all) => ({ default: all.List }))),
})

registerTab({
  kind: "projects",
  where: "conversation",
  whole: true,
  calls: true,
  shape: "page",
  title: () => "Projects",
  Lead: () => <Icon of={IconFolders} size={14} />,
  page: { does: "What your factories work on. Add one, put one away, bring one back.", Icon: IconFolders, find: "project archive restore delete folder repository workstream" },
  View: lazy(() => import("./Projects").then((all) => ({ default: all.Projects }))),
})

registerActions([
  {
    id: "factory.add",
    name: "Add a factory",
    does: "Connects one more factory: on this computer, on another one, or by an address that somebody sent you.",
    group: "App",
    on: "app",
    who: "viewer",
    calls: null,
    run: ({ factory }) => {
      adding.set(true)
      goPage(factory, "factories")
    },
  },
  {
    // It takes the place of the action that only copied a command for a terminal.
    id: "project.add",
    name: "Add a project",
    does: "Brings in a folder or an address, or begins something new, step by step.",
    group: "Work",
    on: "app",
    who: "owner",
    calls: null,
    run: ({ factory }) => goStart(factory),
  },
])
