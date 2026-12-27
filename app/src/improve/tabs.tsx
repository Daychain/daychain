// The improvements as the frame knows them: the list, one of them beside it, and the window on GitHub.

import { IconBrandGithub, IconTrendingUp } from "@tabler/icons-react"
import { lazy } from "react"
import { registerActions } from "../actions"
import { goPage } from "../rooms"
import { registerTab } from "../tabs"
import { Icon } from "../ui/Icon"

registerTab({
  kind: "improvements",
  where: "conversation",
  whole: true,
  calls: true,
  shape: "page",
  title: () => "Improvements",
  Lead: () => <Icon of={IconTrendingUp} size={14} />,
  page: { does: "What gets better, in which order, and whether it helped.", Icon: IconTrendingUp, column: 4, find: "bugs faults wishes reports ideas feedback roadmap backlog issues tickets broken not right" },
  View: lazy(() => import("./List").then((all) => ({ default: all.List }))),
})

registerTab({
  kind: "improvement",
  where: "pane",
  takes: ["result", "list"],
  calls: true,
  shape: "page",
  title: () => "Improvement",
  Lead: () => <Icon of={IconTrendingUp} size={14} />,
  View: lazy(() => import("./One").then((all) => ({ default: all.One }))),
})

registerTab({
  kind: "github",
  where: "conversation",
  whole: true,
  calls: true,
  shape: "page",
  title: () => "GitHub",
  Lead: () => <Icon of={IconBrandGithub} size={14} />,
  page: { does: "Issues that come in, and what stands there about your improvements.", Icon: IconBrandGithub, find: "github issues tracker repository sync comments outside connect" },
  View: lazy(() => import("./GitHub").then((all) => ({ default: all.GitHub }))),
})

/** A line of the list has the focus, or its box or its menu. Elsewhere the letter belongs to the page. */
const onLine = (): boolean => !!document.activeElement?.closest(".improve-order .row-line")

registerActions([
  { id: "improve.pick", name: "Select this improvement", does: "Then you can do one thing with several of them.", group: "Work", on: "app", who: "viewer", calls: null, keys: ["X"], view: "improvements", when: onLine },
  { id: "improve.pick-through", name: "Select all up to this improvement", does: "From the last one you selected to this one.", group: "Work", on: "app", who: "viewer", calls: null, keys: ["Shift+X"], view: "improvements", when: onLine },
  {
    id: "improve.report",
    name: "Say what is not right, or what you wish",
    does: "Opens the list of improvements, with the field for it.",
    group: "Do",
    find: "report bug fault wish idea feedback broken",
    on: "app",
    who: "member",
    calls: "signals.report",
    run: ({ factory }) => {
      goPage(factory, "improvements")
      // The page can still be on its way.
      const look = (tries: number): void => {
        const field = document.querySelector<HTMLElement>(".improve-foot textarea")
        if (field) field.focus()
        else if (tries) setTimeout(() => look(tries - 1), 100)
      }
      look(20)
    },
  },
])
