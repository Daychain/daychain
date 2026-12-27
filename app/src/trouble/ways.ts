// How the pages are opened that take a trouble away. A page that this app does not have is no way, and then there is no button for it.

import type { Factory } from "../factory"
import { goPage } from "../rooms"
import { splitTab, typeOf } from "../tabs"
import type { Ways } from "./useFix"
import type { Page } from "./words"

const PAGES: Record<Page, string> = { vault: "vault", models: "setting:models", computer: "setting:machine", project: "projects", signIn: "" }

export function waysOf(factory: Factory): Ways {
  return Object.fromEntries((Object.keys(PAGES) as Page[]).flatMap((page) => (typeOf(splitTab(PAGES[page]).kind)?.page ? [[page, () => goPage(factory, PAGES[page])]] : [])))
}
/** The page of a trouble that this tab is. */
export const pageIn = (tab: string): Page | undefined => (Object.keys(PAGES) as Page[]).find((page) => PAGES[page] !== "" && PAGES[page] === tab)
