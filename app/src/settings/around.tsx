// What all pages of the settings know: which project they are about, and every value that the factory told. The list comes in
// parts and is read to its end, because a setting that is missing in it is shown as one that nobody told.

import { createContext, useContext, useMemo, type ReactNode } from "react"
import { useCan, useRead, type Got, type Item, type Output, type Problem } from "../calls"
import { useFactory } from "../here"
import { useWhole } from "../people/whole"
import { usePick } from "../remember"
import { useStore } from "../store"
import { doorOf } from "./doors"
import { settingOf } from "./map"
import type { Held } from "./whence"

type Told = Item<"settings.list">
type Project = Output<"projects.list">["items"][number]

export type Around = {
  /** Which project the settings are about. Null: there is none, or it is not known yet. */
  project: Project | null
  projects: readonly Project[]
  choose: (project: string) => void
  /** "reading" until every part of the list is here. `why`: it could not be read, and nothing is claimed about any value. */
  is: "reading" | "there" | "old" | "failed" | "none"
  at: number
  why: Problem | null
  told: ReadonlyMap<string, Told>
  /** It also builds on parts that do not come from Daychain. */
  shared: boolean
  me: string | null
}

const NOTHING = {} as const
const PART = { limit: 100 } as const
const DAYCHAIN = /^github\.com:daychain\/daychain(?:[@ (]|$)/
const Context = createContext<Around | null>(null)

export function useAround(): Around {
  const around = useContext(Context)
  if (!around) throw new Error("A setting stands outside of the settings.")
  return around
}

export function Around({ children }: { children: ReactNode }) {
  const { bench } = useFactory()
  const ws = useStore(bench.store, (state) => state.ws)
  const [chosen, choose] = usePick("settings/project", "")
  const all = useRead("projects.list", PART)
  const projects = all.data?.items ?? NO_PROJECTS
  const project = projects.find(({ id }) => id === chosen) ?? projects.find(({ id }) => id === ws) ?? projects[0] ?? null
  const can = useCan("settings.list", project?.id)
  const list = useWhole("settings.list", project && (can === "yes" || can === "away") ? { project: project.id, ...PART } : null)
  const mayImports = useCan("imports.list")
  const imports = useRead("imports.list", mayImports === "yes" ? PART : null)
  const me = useRead("me.get", NOTHING).data?.person?.id ?? null

  const more = list.is === "there" && list.data.more

  const told = useMemo(() => new Map((list.data?.items ?? []).map((each) => [each.key, each])), [list.data])
  const shared = !!imports.data?.items.some(({ source }) => !DAYCHAIN.test(source))
  const value = useMemo((): Around => {
    // The example has no factory files, and so no settings that anybody could read.
    const without = list.is === "failed" && list.why.code === "not-now"
    const failed = all.is === "failed" ? all.why : list.is === "failed" && !without ? list.why : null
    const nowhere = without || (all.is !== "loading" && (!project || can === "no" || can === "role"))
    const is = failed ? "failed" : nowhere ? "none" : list.is === "loading" || more ? "reading" : list.is === "old" ? "old" : "there"
    return { project, projects, choose, is, at: list.is === "old" ? list.at : 0, why: failed, told, shared, me }
  }, [all, list, more, project, projects, choose, can, told, shared, me])
  return <Context value={value}>{children}</Context>
}
const NO_PROJECTS: readonly Project[] = []

/** The keys that stand for one entry of the map, as the factory writes them. */
export function useKeysOf(): (entryKey: string) => string[] {
  const { told } = useAround()
  const by = useMemo(() => {
    const all = new Map<string, string[]>()
    for (const key of told.keys()) {
      const entry = settingOf(key)?.key
      if (entry) all.set(entry, [...(all.get(entry) ?? []), key])
    }
    return all
  }, [told])
  return (entryKey) => by.get(entryKey) ?? (entryKey.includes("<") ? [] : [entryKey])
}

const SERVICE: Record<string, keyof Output<"factory.settings">> = { "service.zone": "zone", "service.port": "port", "service.address": "address", "service.computersMb": "computersMb", "service.bind": "bind", "service.hosts": "hosts", "service.localSignIn": "localSignIn", "service.updatesFrom": "updatesFrom", "service.copiesIn": "copiesIn", "service.copiesKept": "copiesKept" }

export type Known = { held: Held | null; is: "reading" | "there" | "untold" | "failed" }

/**
 * One value as it counts now. Most stand in the list of settings. What the engine and the service keep for themselves is asked
 * of them: the list has what the files say, also when somebody chose something else in the app since.
 */
export function useHeld(key: string): Known {
  const { project, told, is, me } = useAround()
  const door = doorOf(key)
  const id = project?.id
  const mayRecord = useCan("records.list")
  const last = useRead("records.list", door?.said && mayRecord === "yes" && (door.service || id) ? recordOf(door.name, door.service ? null : id!) : null)
  const limits = useRead("limits.get", key === "budgets.dayUsd" && id ? { project: id } : null)
  const mayImprove = useCan("improvements.settings", id)
  const improve = useRead("improvements.settings", key.startsWith("improvements.") && id && mayImprove === "yes" ? { project: id } : null)
  const about = useRead("factory.about", key === "service.name" ? NOTHING : null)
  const mayService = useCan("factory.settings")
  const service = useRead("factory.settings", Object.hasOwn(SERVICE, key) && mayService === "yes" ? NOTHING : null)

  const entry = door?.said && last.data?.items.find((each) => each.ok && door.said!(each.detail))
  const said = entry ? door!.said!(entry.detail) : null
  const by = entry ? { name: entry.by.kind === "person" && entry.by.id === me ? null : entry.by.name, at: entry.at } : undefined

  const own = (got: Got<unknown>, value: unknown, more: Partial<Held> = {}): Known =>
    got.is === "loading" ? { held: null, is: "reading" } : got.is === "failed" ? { held: null, is: "failed" } : { held: { value, from: "service", where: null, locked: false, by, ...more }, is: "there" }

  if (key.startsWith("improvements.")) {
    if (mayImprove !== "yes") return { held: null, is: mayImprove === "unknown" ? "reading" : "untold" }
    const now = improve.data
    return own(improve, key === "improvements.way" ? now?.way : now?.daychain, { from: now?.by ? "person" : "daychain", ...(now?.by && now.at && key === "improvements.way" ? { by: { name: now.by, at: now.at } } : {}) })
  }
  if (key === "service.name") return own(about, about.data?.name)
  if (Object.hasOwn(SERVICE, key)) return mayService === "yes" ? own(service, service.data?.[SERVICE[key]!]) : { held: null, is: mayService === "unknown" ? "reading" : "untold" }

  const row = told.get(key)
  if (!row) return { held: null, is: is === "reading" ? "reading" : is === "failed" ? "failed" : "untold" }
  const held: Held = { value: row.value, from: row.from, where: row.where, locked: row.locked }
  const day = limits.data?.lines.find(({ of }) => of === "day")
  if (key === "budgets.dayUsd" && day && day.usd !== null && day.usd !== row.value) return { held: { ...held, value: day.usd, from: "project", where: null, by, under: { value: row.value } }, is: "there" }
  // The engine keeps this choice, and the list still says what the files have. The record knows both.
  if (said && "value" in said && typeof said.value === "string") return { held: { ...held, value: said.value, from: "person", where: null, by, ...(said.value === row.value ? {} : { under: { value: row.value } }) }, is: "there" }
  return { held, is: "there" }
}
/** The last changes of one kind, the newest first. */
export const recordOf = (operation: string, project: string | null) => ({ operation, ...(project ? { target: project } : {}), limit: 20 })
