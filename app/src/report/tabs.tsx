// The report about Daychain, what is new, the tour and the help, as the frame knows them. This file is in the first page of the
// app, so it only says that they are there. Each is loaded when it is opened.

import { IconHelpCircle } from "@tabler/icons-react"
import { lazy, Suspense, useEffect } from "react"
import { registerActions } from "../actions"
import { useFactory } from "../here"
import { registerOver } from "../slots"
import { useStore } from "../store"
import { registerTab } from "../tabs"
import { Icon } from "../ui/Icon"
import { beginTour, due, lookDue, over, show, showNews } from "./state"

registerTab({
  kind: "help",
  where: "conversation",
  whole: true,
  calls: true,
  moves: true,
  shape: "page",
  title: ({ arg }) => (arg === "keys" ? "Every key" : "Help"),
  Lead: () => <Icon of={IconHelpCircle} size={14} />,
  page: { does: "Answers in plain words, every key, and the pages to read. All of it stays in the app.", Icon: IconHelpCircle, find: "docs manual handbook guide how question faq support learn" },
  View: lazy(() => import("./Help").then((all) => ({ default: all.Help }))),
})

const VIEWS = {
  report: lazy(() => import("./Report").then((all) => ({ default: all.Report }))),
  news: lazy(() => import("./News").then((all) => ({ default: all.News }))),
  tour: lazy(() => import("./Tour").then((all) => ({ default: all.Tour }))),
}
const Quiet = lazy(() => import("./Quiet").then((all) => ({ default: all.Quiet })))

registerOver(function OverAll() {
  const open = useStore(over, (state) => state.open)
  const waits = useStore(due, (what) => what)
  const signedIn = useStore(useFactory().login, (login) => !!login.token)
  useEffect(() => (signedIn ? lookDue() : undefined), [signedIn])
  const View = open ? VIEWS[open] : null
  return <Suspense>{!signedIn && open !== "report" ? null : View ? <View /> : waits ? <Quiet due={waits} /> : null}</Suspense>
})

registerActions([
  { id: "report", name: "Report a problem with Daychain", does: "You see what goes along before it is sent.", group: "Do", find: "bug feedback help broken wrong missing wish", on: "app", who: "viewer", calls: null, keys: ["Mod+Shift+R"], desktop: true, run: () => show("report") },
  { id: "tour", name: "Show me around", does: "Short cards beside what they explain. Leave it when you like, and go on later.", group: "Do", find: "help tour intro start learn", on: "app", who: "viewer", calls: null, run: beginTour },
  { id: "news", name: "What is new in Daychain", does: "What the last version brought, in four lines.", group: "Do", find: "changelog release notes version update", on: "app", who: "viewer", calls: null, run: showNews },
])
