// The people and the outside agents as the frame knows them: two pages, and what the search and the menus offer.

import { IconPlugConnected, IconUsers } from "@tabler/icons-react"
import { lazy } from "react"
import { registerActions } from "../actions"
import { goPage } from "../rooms"
import { registerTab } from "../tabs"
import { Icon } from "../ui/Icon"
import { connect, inviting } from "./asked"

registerTab({
  kind: "people",
  where: "conversation",
  whole: true,
  calls: true,
  shape: "page",
  title: () => "People",
  Lead: () => <Icon of={IconUsers} size={14} />,
  page: { does: "Who is in, what each may do, their devices, and the way in for one more.", Icon: IconUsers, find: "team member owner viewer role invite invitation device phone sign out permission rights access user" },
  View: lazy(() => import("./People").then((all) => ({ default: all.People }))),
})

registerTab({
  kind: "guests",
  where: "conversation",
  whole: true,
  calls: true,
  shape: "page",
  title: () => "Outside agents",
  Lead: () => <Icon of={IconPlugConnected} size={14} />,
  page: { does: "Claude Code, Codex and others that work with the factory: what each may do and did, and how to end it.", Icon: IconPlugConnected, find: "claude code codex cursor copilot mcp connect program agent limits api script shut out" },
  View: lazy(() => import("./Guests").then((all) => ({ default: all.Guests }))),
})

registerActions([
  {
    id: "app.devices",
    name: "Signed-in devices",
    does: "Who is in on which devices, and signing one out.",
    group: "App",
    on: "app",
    who: "owner",
    calls: "devices.list",
    run: ({ factory }) => goPage(factory, "people"),
  },
  {
    id: "people.invite",
    name: "Invite somebody",
    does: "Makes a way in for one more person. It works once.",
    group: "App",
    on: "app",
    who: "owner",
    calls: "invites.create",
    run: ({ factory }) => {
      goPage(factory, "people")
      inviting.set("person")
    },
  },
  {
    id: "people.phone",
    name: "Connect my phone",
    does: "Makes a way in for one more device of yours.",
    group: "App",
    on: "app",
    who: "member",
    calls: "invites.create",
    run: ({ factory }) => {
      goPage(factory, "people")
      inviting.set("phone")
    },
  },
  {
    id: "guests.connect",
    name: "Connect Claude Code or another agent",
    does: "Shows the line that lets an outside agent work with this factory.",
    group: "App",
    on: "app",
    who: "member",
    calls: "programs.create",
    run: ({ factory }) => {
      goPage(factory, "guests")
      connect("claude-code")
    },
  },
])
