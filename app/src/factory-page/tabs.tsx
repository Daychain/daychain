// "How this factory works" as the frame knows it: one page, and what the search and the box offer of it.

import { IconRoute } from "@tabler/icons-react"
import { lazy } from "react"
import { registerActions, type Action } from "../actions"
import { isName } from "../calls/line"
import { goPage } from "../rooms"
import { registerTab } from "../tabs"
import { Icon } from "../ui/Icon"
import { form, NEW_REQUEST, NEW_SKILL, openSheet, showPart } from "./asked"

export const KIND = "factory"

registerTab({
  kind: KIND,
  where: "conversation",
  whole: true,
  calls: true,
  shape: "page",
  title: () => "How this factory works",
  Lead: () => <Icon of={IconRoute} size={14} />,
  page: {
    does: "The way of a wish through the factory: who does each step, what they know, and by which rules.",
    Icon: IconRoute,
    find: "steps blueprint workflow workers agents roles skills lessons rules names voices language library saved requests prompts history versions go back undo",
  },
  View: lazy(() => import("./FactoryPage").then((all) => ({ default: all.FactoryPage }))),
})

const action = (each: Omit<Action, "group" | "on">): Action => ({ group: "App", on: "app", ...each }) as Action

registerActions([
  action({
    id: "factory.rule",
    name: "Make a rule for all work",
    does: "Your words become a rule. You see what it changes before it holds.",
    who: "member",
    calls: "memory.write",
    find: "always never rule convention lesson tell the team",
    run: ({ factory }) => {
      showPart(factory, "rules")
      goPage(factory, KIND)
    },
  }),
  action({
    id: "factory.skill",
    name: "Write a skill",
    does: "A page of advice that your team opens when its work asks for it.",
    who: "owner",
    calls: "parts.create",
    find: "teach knowledge how to instructions",
    run: ({ factory }) => {
      showPart(factory, "skills")
      goPage(factory, KIND)
      form.set(NEW_SKILL)
    },
  }),
  ...(isName("library.save")
    ? [
        action({
          id: "factory.request",
          name: "Keep a request for later",
          does: "Words that you use again and again, with blanks to fill in.",
          who: "member",
          calls: "library.save",
          find: "template saved prompt library snippet",
          run: ({ factory }) => {
            showPart(factory, "rules")
            goPage(factory, KIND)
            form.set(NEW_REQUEST)
          },
        }),
      ]
    : []),
  action({
    id: "factory.versions",
    name: "Go back to an earlier factory version",
    does: "Every change of its steps, colleagues, skills and settings, and the way back over any of them.",
    who: "viewer",
    calls: "history.list",
    find: "undo restore history rollback before",
    run: ({ factory }) => {
      goPage(factory, KIND)
      openSheet({ is: "versions" })
    },
  }),
])
