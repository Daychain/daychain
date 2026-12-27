// The settings as the frame knows them: one page, whose parts are called "setting:<part>".

import { IconSettings } from "@tabler/icons-react"
import { lazy } from "react"
import { registerActions } from "../actions"
import { goPage } from "../rooms"
import { registerTab, tabId } from "../tabs"
import { Icon } from "../ui/Icon"
import { titleOf } from "./titles"

const KIND = "setting"

registerTab({
  kind: KIND,
  where: "conversation",
  whole: true,
  calls: true,
  moves: true,
  shape: "page",
  // "Settings" is the name of the action that leads here. Two of one name could not be told apart where people look for one.
  title: ({ arg }) => titleOf(arg) ?? "All settings",
  Lead: () => <Icon of={IconSettings} size={14} />,
  page: { does: "Everything that can be set, for the factory and for you, and one field to find it.", Icon: IconSettings, find: "preferences options configure change limits models protection look keyboard privacy record" },
  View: lazy(() => import("./Settings").then((all) => ({ default: all.Settings }))),
})

registerActions([
  {
    id: "app.settings",
    name: "Settings",
    does: "Everything that can be set, for the factory and for you, and one field to find it.",
    group: "App",
    find: "preferences options configure change",
    on: "app",
    who: "viewer",
    calls: null,
    keys: ["Mod+,"],
    run: ({ factory }) => goPage(factory, KIND),
  },
  {
    id: "app.record",
    name: "Record of changes",
    does: "Who did what, and who said yes.",
    group: "App",
    find: "audit log history",
    on: "app",
    who: "owner",
    calls: "records.list",
    run: ({ factory }) => goPage(factory, tabId(KIND, "record")),
  },
])
