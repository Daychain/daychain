// The pages that only a phone has, where one page shows at a time: the goals, and everything without a place at the
// bottom. In a window the column holds them. A screen that brings a page of the same kind is the one that shows.

import { IconDots, IconTarget } from "@tabler/icons-react"
import { lazy } from "react"
import { registerTab, typeOf, type TabType } from "../tabs"

const pages = () => import("./PhonePages")
const page = (kind: string, name: string, Icon: NonNullable<TabType["page"]>["Icon"], View: TabType["View"]): void => {
  if (!typeOf(kind)) registerTab({ kind, where: "conversation", whole: true, calls: true, title: () => name, shape: "list", page: { does: "", Icon, phone: true }, View })
}

page("goals", "Goals", IconTarget, lazy(() => pages().then((all) => ({ default: all.PhoneGoals }))))
page("more", "More", IconDots, lazy(() => pages().then((all) => ({ default: all.PhoneMore }))))
