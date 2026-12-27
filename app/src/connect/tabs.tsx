// The connections, the vault and the automations as the frame knows them: three pages, and what the search and the box offer.
// A page stands in the list as soon as the app knows the calls behind it. What this one factory cannot do, the page says itself.

import { IconClock, IconKey, IconPlug } from "@tabler/icons-react"
import { lazy } from "react"
import { registerActions, type Action } from "../actions"
import { isName } from "../calls/line"
import { goPage } from "../rooms"
import { registerTab } from "../tabs"
import { Icon } from "../ui/Icon"
import { door, find, making, NEW_KEY, putting } from "./asked"

const has = { connections: isName("connectors.list") || isName("plugins.list"), vault: isName("secrets.list"), automations: isName("automations.list") }

const page = { where: "conversation", whole: true, calls: true, shape: "page" } as const

if (has.connections)
  registerTab({
    ...page,
    kind: "connections",
    title: () => "Connections",
    Lead: () => <Icon of={IconPlug} size={14} />,
    page: { does: "Other services that your team may use, and what for. Skills and plugins from elsewhere.", Icon: IconPlug, find: "connector connect service plugin skill mcp tool library slack github linear sentry notion integration extension" },
    View: lazy(() => import("./Connections").then((all) => ({ default: all.Connections }))),
  })

if (has.vault)
  registerTab({
    ...page,
    kind: "vault",
    title: () => "Vault",
    Lead: () => <Icon of={IconKey} size={14} />,
    page: { does: "Keys and passwords for other services: who uses each, and what needs a new one.", Icon: IconKey, find: "key secret password token api credential 1password keychain sign in" },
    View: lazy(() => import("./Vault").then((all) => ({ default: all.Vault }))),
  })

registerTab({
  ...page,
  kind: "automations",
  title: () => "Automations",
  Lead: () => <Icon of={IconClock} size={14} />,
  page: { does: "Work that starts by itself, reports from outside, and telling another service.", Icon: IconClock, find: "schedule cron timer daily weekly trigger event automation webhook inlet report monitor hook" },
  View: lazy(() => import("./Automations").then((all) => ({ default: all.Automations }))),
})

const action = (each: Omit<Action, "group" | "on" | "who">): Action => ({ group: "App", on: "app", who: "owner", ...each }) as Action

registerActions([
  ...(has.connections
    ? [
        action({
          id: "connections.find",
          name: "Connect a service",
          does: "Finds a service, a skill or a plugin, and shows what it can do before anything is added.",
          calls: "connectors.add" as never,
          run: ({ factory }) => {
            goPage(factory, "connections")
            find()
          },
        }),
      ]
    : []),
  ...(has.vault
    ? [
        action({
          id: "vault.add",
          name: "Put in a key",
          does: "Asks what it is for. The value is typed in a window of its own.",
          calls: "secrets.remove" as never,
          run: ({ factory }) => {
            goPage(factory, "vault")
            putting.set(NEW_KEY)
          },
        }),
      ]
    : []),
  ...(has.automations
    ? [
        action({
          id: "automations.add",
          name: "Let something start by itself",
          does: "At a time, or when something happens.",
          calls: "automations.create" as never,
          run: ({ factory }) => {
            goPage(factory, "automations")
            making.set({ id: null, version: null, name: "", what: "", starts: "time", cron: "", event: null, usdPerRun: "2", runsPerDay: "" })
          },
        }),
      ]
    : []),
  action({
    id: "automations.inlet",
    name: "Make an address for reports",
    does: "A monitor, a form on your site or another service can send reports there.",
    calls: "inlets.create",
    run: ({ factory }) => {
      goPage(factory, "automations")
      door.set("in")
    },
  }),
  action({
    id: "automations.hook",
    name: "Tell another service what happens here",
    does: "An address of yours hears of it, signed with a key.",
    calls: "webhooks.create",
    run: ({ factory }) => {
      goPage(factory, "automations")
      door.set("out")
    },
  }),
])
