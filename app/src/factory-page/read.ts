// What this factory says about itself, in the form in which the page shows it: who works here, what they know, and the steps.
// All of it comes from the list of settings, which has every value with the place where it was set.

import { useMemo } from "react"
import { namesIn } from "../../../extend/settings"
import { useCan, useList } from "../calls"
import { isThere, type Row } from "../connect/use"
import { useReadSoon } from "../change/soon"
import type { Agent } from "../goal/words"
import { useAround } from "../settings/around"
import { crewOf } from "../start/crew"
import { firstSentence, plain, seatOf, STAGES, stagesOf } from "./way"

/** A name and how that one sounds. */
export type Voice = { is: string; sounds: string[] }
export type Worker = {
  /** Its name in the files: "@daychain/coder". */
  key: string
  /** "Coder", and what it does. */
  title: string
  does: string
  names: string[]
  voices: Readonly<Record<string, Voice>>
  /** The stages of the work that it does. */
  stages: string[]
  /** The seat that its face is from, "coder" of "coder-2". */
  role: string
  /** All seats that it has in the team. Somebody who does the steps of two has both. */
  roles: string[]
  /** Whoever works under it now. */
  seats: Agent[]
  /** What they do now, all together. Left out: the factory did not say yet. */
  state?: Agent["state"]
}
export type Skill = {
  key: string
  title: string
  /** What it says of itself: when it helps. Agents see only this until they open it. */
  when: string
  on: boolean
  roles: string[]
  /** Made here, and not brought by Daychain or a shared part. */
  own: boolean
  /** How often somebody opened it. Null: this factory does not say. */
  opened: number | null
  problem: string | null
}

const NOBODY: readonly Agent[] = []
const SEATS: ReadonlySet<string> = new Set(Object.values(STAGES).flatMap(({ role }) => role ?? []))
const lines = (value: unknown): string[] => (Array.isArray(value) ? value.filter((each): each is string => typeof each === "string") : [])
const isThing = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

/** Voices as the files have them. People write files by hand, so one that has another form is left out. */
export function voicesOf(value: unknown): Record<string, Voice> {
  if (!isThing(value)) return {}
  return Object.fromEntries(Object.entries(value).flatMap(([name, voice]) => (isThing(voice) && typeof voice.is === "string" ? [[name, { is: voice.is, sounds: lines(voice.sounds) }]] : [])))
}

/** The stages of the work and who does each, in their order. */
export function useStages(): { stage: string; worker: string }[] {
  const { told } = useAround()
  return useMemo(() => {
    const by = new Map<string, string>()
    for (const [key, { value }] of told) if (key.endsWith("/worker") && key.startsWith("blueprint/") && typeof value === "string") by.set(namesIn(key)?.stage ?? key.split("/")[1]!, value)
    return stagesOf(by.keys()).map((stage) => ({ stage, worker: by.get(stage)! }))
  }, [told])
}

/** Everybody who can work here, in the order in which they come into a goal. */
export function useWorkers(): Worker[] {
  const { told, project } = useAround()
  const stages = useStages()
  const can = useCan("agents.list", project?.id)
  const [agents] = useList("agents.list", project && isThere(can) ? { project: project.id, limit: 200 } : null)
  const mayParts = useCan("parts.list", project?.id)
  const [parts] = useList("parts.list", project && isThere(mayParts) ? { project: project.id, kind: "worker", limit: 200 } : null)
  const seats = agents.data?.items ?? NOBODY
  const known = agents.data !== null
  const files = parts.data?.items
  return useMemo(() => {
    const keys = [...new Set([...told.keys()].flatMap((key) => (key.startsWith("workers/") ? (namesIn(key)?.worker ?? []) : [])))]
    const value = (key: string, what: string): unknown => told.get(`workers/${key}/${what}`)?.value
    const all = keys.map((key): Worker => {
      const mine = stages.filter(({ worker }) => worker === key).map(({ stage }) => stage)
      const kind = key.split("/").at(-1)!
      const roles = [...new Set(mine.flatMap((stage) => seatOf(stage) ?? []))]
      const role = SEATS.has(kind) ? kind : (roles[0] ?? kind)
      const about = files?.find((part) => part.name === key || part.name === kind)?.about ?? ""
      const [{ name, does }] = crewOf([{ name: key, about }]) as [ReturnType<typeof crewOf>[number]]
      // Whoever has the step of a seat sits there, whatever its own name is.
      const there = seats.filter((agent) => roles.includes(agent.role))
      const state = (["working", "waiting"] as const).find((each) => there.some((agent) => agent.state === each)) ?? "idle"
      return { key, title: name, does, names: lines(value(key, "names")), voices: voicesOf(value(key, "voices")), stages: mine, role, roles, seats: there, ...(known ? { state } : {}) }
    })
    const order = crewOf(all.map(({ key }) => ({ name: key, about: "" }))).map(({ id }) => id)
    return all.sort((a, b) => order.indexOf(`${a.key.split("/").at(-1)}-1`) - order.indexOf(`${b.key.split("/").at(-1)}-1`))
  }, [told, stages, seats, known, files])
}
/** Whom somebody meets there: those who work now, or the first names of the list. */
export const namesOf = ({ names, seats }: Pick<Worker, "names" | "seats">): string[] => (seats.length ? seats.map(({ name }) => name) : names.slice(0, 1))

/** The text of a file without the lines at its top that are for programs. */
export const bodyOf = (file: string): string => file.replace(/^---\n[\s\S]*?\n---\n?/, "").trim()
/**
 * What a worker is told is one text: Daychain's words, then what somebody here added. `file` is the file of this factory,
 * which has only the second. Without such a file nothing was added.
 */
export function apart(told: string, file: string | null): { theirs: string; yours: string } {
  const all = told.replace(/\{\{\s*additional_instructions\s*\}\}/g, "").trim()
  const yours = file ? bodyOf(file).replace(/\{\{\s*additional_instructions\s*\}\}/g, "").trim() : ""
  return yours && yours !== all && all.endsWith(yours) ? { theirs: all.slice(0, -yours.length).trim(), yours } : { theirs: file && yours === all ? "" : all, yours: file && yours === all ? all : "" }
}

type Used = Row<"skills.used">
const NONE: readonly Used[] = []
/** What the team knows how to do. */
export function useSkills(): Skill[] {
  const { told, project } = useAround()
  const used = useReadSoon("skills.used", project ? { project: project.id, limit: 200 } : null, project?.id)
  const rows = used?.data?.items ?? (used ? NONE : null)
  return useMemo(() => {
    const keys = [...told.keys()].filter((key) => key.startsWith("skills/") && !/\/(on|roles)$/.test(key)).map((key) => key.slice("skills/".length))
    return keys
      .map((key): Skill => {
        const it = told.get(`skills/${key}`)!
        const short = key.split("/").at(-1)!
        const mine = rows?.filter(({ skill }) => skill === key || skill === short) ?? []
        return {
          key,
          title: plain(key),
          when: typeof it.value === "string" ? it.value : "",
          on: told.get(`skills/${key}/on`)?.value !== false,
          roles: lines(told.get(`skills/${key}/roles`)?.value),
          own: it.from === "factory" || it.from === "project",
          opened: rows ? mine.filter(({ attempt }) => attempt !== null).length : null,
          problem: mine.find(({ problem }) => problem)?.problem ?? null,
        }
      })
      .sort((a, b) => Number(b.own) - Number(a.own) || a.title.localeCompare(b.title))
  }, [told, rows])
}
/** What a skill is about, without the sentence that tells agents when to open it. */
export const aboutSkill = ({ when }: Pick<Skill, "when">): string => firstSentence(when)
/** Whether this colleague is offered it. A skill names the seats. One without a step is offered what is for its name. */
export const gets = ({ role, roles: seats }: Pick<Worker, "role" | "roles">, { roles }: Pick<Skill, "roles">): boolean => (seats.length ? seats : [role]).some((seat) => roles.includes(seat))
