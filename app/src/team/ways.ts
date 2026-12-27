// What this factory can show of a colleague at work. Every part of the page asks here whether it is drawn.

import type { Id } from "@protocol"
import type { Name } from "../../../api/operations"
import { useCanSoon } from "../change/soon"

/** It can be asked for. While the factory does not answer, what was there stays. */
export function useMaySee(name: Name, project: Id): boolean {
  const can = useCanSoon(name, project)
  return can === "yes" || can === "away"
}

export type Ways = { /** What the factory can do was heard. Before that, nothing is said to be missing. */ known: boolean; watch: boolean; story: boolean; screen: boolean; browser: boolean; terminal: boolean; files: boolean }
export const useWays = (project: Id): Ways => ({
  known: useCanSoon("attempts.get", project) !== "unknown",
  watch: useMaySee("agents.watch", project),
  story: useMaySee("attempts.story", project),
  screen: useMaySee("agents.screen", project),
  browser: useMaySee("agents.browser", project),
  terminal: useMaySee("agents.terminal", project),
  files: useMaySee("agents.files", project),
})
