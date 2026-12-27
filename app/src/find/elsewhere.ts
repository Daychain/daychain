// What the service finds by its words: messages, decisions, questions, notes and files. The app holds only the names of
// things, so for these it asks. A factory that cannot search yet says so once, and the box says that they are not
// searched: nobody may take "nothing found" for "it is not there".

import { useEffect, useRef, useState } from "react"
import { callsOf } from "../calls"
import type { SearchHit } from "../check"
import type { Factory } from "../factory"
import { factories } from "../here"
import { seatOf } from "../shell/seat"
import { useStore } from "../store"
import { tabId } from "../tabs"
import type { Entry, Kind } from "./search"

/** The next letter comes sooner than this, so only the word that somebody stopped at is asked for. */
const PAUSE_MS = 250

/** The factories that said they cannot. They are asked again in the next run of the app. */
const cannot = new WeakSet<Factory>()

export type Elsewhere = { entries: Entry[]; says: string }
const NOTHING: Elsewhere = { entries: [], says: "" }
const WHAT = "Messages, decisions and files"

/** The page that shows a hit. What has no page of its own opens the project it is in. */
const placeOf = ({ kind, id }: SearchHit): { ws: boolean; id: string } => {
  if (kind === "goal") return { ws: true, id: tabId("goal-result", id) }
  if (kind === "task") return { ws: true, id: tabId("goal-task", id) }
  if (kind === "change") return { ws: true, id: tabId("review", id) }
  if (kind === "question" || kind === "decision") return { ws: false, id: "foryou" }
  return { ws: true, id: kind === "message" ? "everyone" : kind === "file" ? "goal-changes" : "" }
}

/** The titles that the box has already, by the factory, the project and the id. */
export type Titles = ReadonlyMap<string, string>
const NONE: Titles = new Map()
export const titlesOf = (parts: readonly Entry[][]): Titles =>
  new Map(parts.flat().flatMap(({ kind, key, name }): [string, string][] => (kind === "goal" || kind === "task" ? [[key.replace(/\/(?:goal|task)\/([^/]+)$/, "/$1"), name]] : [])))

/** The service puts its own short names into what it writes itself. Here a thing is called by its title, or not at all. */
const named = (text: string, titleOf: (id: string) => string | undefined): string =>
  text
    .replace(/\bVAL-[A-Z0-9-]+(?::\s*|\b)/g, "")
    .replace(/(\s(?:in|to|of|for))?(\s|^)([GTQ]\d+)\b/g, (_, word: string = "", space: string, id: string) => (titleOf(id) ? `${word}${space}“${titleOf(id)}”` : ""))

/** A hit as an entry of the box. Null when it is of a project that this person was not told of, or stands in the list already. */
export function entryOf(factory: Factory, hit: SearchHit, several: boolean, at = factory.seat.get().name, titles = NONE): Entry | null {
  const state = factory.app.get()
  const workstream = state.workstreams.find((each) => each.id === hit.project)
  const titleOf = (id: string) => titles.get(`${factory.id}/${hit.project}/${id}`)
  // By its title it is found above. By something inside it, only here.
  const known = ["goal", "task", "change"].includes(hit.kind) && titleOf(hit.id) !== undefined
  if (!workstream || (known && (!hit.title || hit.title === hit.part))) return null
  const { ws, id } = placeOf(hit)
  const own = hit.kind === "message" || hit.kind === "decision" ? named(hit.title, titleOf) : hit.title
  const part = hit.kind === "decision" ? named(hit.part, titleOf) : hit.part
  return {
    key: `${factory.id}/${hit.project}/text/${hit.kind}/${hit.id}`,
    kind: "text",
    name: own || part,
    note: [hit.kind ? hit.kind[0]!.toUpperCase() + hit.kind.slice(1) : "", own && own !== part ? part : ""].filter(Boolean).join(": "),
    where: several ? `${workstream.name}, ${at}` : workstream.name,
    at: hit.at || undefined,
    words: "",
    open: { factory, ws: ws ? hit.project : null, id },
  }
}

/** Asks every factory for what was typed, after a short pause. Older answers never take the place of a newer one. */
export function useElsewhere(text: string, kind: Kind | null, things: readonly Entry[][]): Elsewhere {
  const all = useStore(factories, (list) => list)
  const [found, setFound] = useState<Elsewhere & { text: string }>({ ...NOTHING, text: "" })
  const latest = useRef(things)
  latest.current = things
  const wanted = kind === null && text.length > 1
  useEffect(() => {
    if (!wanted) return
    const stop = new AbortController()
    const timer = setTimeout(async () => {
      const asked = all.filter((factory) => factory.login.get().token)
      const answers = await Promise.all(asked.map(async (factory) => ({ factory, answer: cannot.has(factory) ? null : await factory.api.search(text, stop.signal) })))
      if (stop.signal.aborted) return
      const without: string[] = []
      const failed: string[] = []
      const titles = titlesOf(latest.current)
      const entries = answers.flatMap(({ factory, answer }) => {
        if (answer?.ok) return answer.data.items.flatMap((hit) => entryOf(factory, hit, all.length > 1, seatOf(factory).name, titles) ?? [])
        // An older service does not know the question at all. It answers as for any page that is not there.
        if (!answer || answer.code === "not-built" || answer.status === 404) cannot.add(factory), without.push(seatOf(factory).name)
        // That a factory does not answer is said once, for everything of it.
        else if (callsOf(factory).status.get().is !== "away") failed.push(`${all.length > 1 ? `${seatOf(factory).name}: ` : ""}${answer.error}`)
        return []
      })
      const one = all.length < 2
      setFound({
        text,
        entries,
        says: [without.length ? `${WHAT} are not searched: ${one ? "this factory" : without.join(" and ")} cannot do that yet.` : "", failed.length ? `${WHAT} could not be searched. ${failed.join(" ")}` : ""].filter(Boolean).join(" "),
      })
    }, PAUSE_MS)
    return () => {
      clearTimeout(timer)
      stop.abort()
    }
  }, [all, text, wanted])
  if (!wanted) return NOTHING
  if (found.text === text) return found
  // Until the answer is there: the last hits would be of other words.
  return all.every((factory) => cannot.has(factory)) ? { entries: [], says: found.says } : { entries: [], says: `Looking through ${WHAT.toLowerCase()} too.` }
}
