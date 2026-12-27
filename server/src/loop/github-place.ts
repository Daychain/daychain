// The one place outside that a project is connected to: opening it with its key, looking at it before anything goes there, and what a person does with
// the connection itself. A person agreed to one place, and when it becomes another one nothing goes there until they agree again.

import { randomBytes } from "node:crypto"
import { no } from "../no"
import type { Id, Millis } from "../protocol"
import type { Connection, GitHub, GitHubOptions } from "./github"
import { Stop } from "./github-give"
import type { GitHubStore, Link } from "./github-store"
import { type Place, type Tracker, type TrackerKind, troubleIn } from "./github-tracker"
import { RATE_MOST_MS } from "./numbers"
import type { Who } from "./types"
import { listed } from "./words"

export type PlaceOptions = {
  o: GitHubOptions
  store: GitHubStore
  now: () => Millis
  kindOf: (link: Pick<Link, "tracker">) => TrackerKind
  nameOf: (link: Pick<Link, "tracker">) => string
  trackers: Record<string, TrackerKind>
  /** One connection as a person sees it. */
  show: (link: Link) => Connection
  /** It works again, so what was said about trouble is over. */
  worked: (link: Link) => void
}
export function person(by: Who, what: string): Extract<Who, { kind: "person" }> { return by.kind === "person" ? by : no("person-only", `Only a person ${what}.`) }

export function openPlaces({ o, store, now, kindOf, nameOf, trackers, show, worked }: PlaceOptions) {
  /**
   * Until when a tracker asked for quiet. A limit is that of the account, so it holds for every project and for people who wait as well. `tried`: a person
   * asked for one try before it was over, and there is only one.
   */
  const quiet = new Map<string, { until: Millis; tried: boolean }>(), limited = (tracker: string): number => Math.max(0, (quiet.get(tracker)?.until ?? 0) - now())
  /** Nobody waits for ever because of one wrong number: more than a few hours are not believed. */
  function hush(tracker: string, retryAt: Millis | null, least: Millis): Millis {
    const until = Math.min(Math.max(retryAt ?? 0, now() + least), now() + RATE_MOST_MS)
    quiet.set(tracker, { until, tried: quiet.get(tracker)?.tried ?? false })
    return until
  }
  /** Lets a person's own look go out once although the tracker asked for quiet: what it said can have been wrong. */
  function insist(tracker: string): void {
    const is = quiet.get(tracker)
    if (!is || is.until <= now()) return
    if (is.tried) no("slow-down", `${nameOf({ tracker })} asks to wait because of too many requests.`, { retry: Math.ceil(limited(tracker) / 1000) })
    quiet.set(tracker, { until: now(), tried: true })
  }
  /** It answered, so there is no limit any more. */
  const heard = (tracker: string): void => void quiet.delete(tracker)

  const here = (project: Id): Link => store.link(project) ?? no("not-found", "This project is not connected to a place with issues.", { at: "project" })
  const open = (link: Pick<Link, "project" | "tracker" | "name" | "key" | "by_name">, why: string): Tracker => {
    const kind = kindOf(link), tracker: Tracker = kind.open({
      place: link.name, now, key: async () => (o.send ? "kept in the vault" : o.key ? o.key(link.project, link.key) : ""), ...(o.send ? { send: (request: Request) => o.send!(link.project, link.key, request) } : {}),
      left: bytes => o.left?.({ project: link.project, host: tracker.host, why, allowedBy: link.by_name, bytes }),
    })
    return tracker
  }
  const news = (link: Pick<Link, "tracker" | "project">, what: string): string => `${link.tracker}:${link.project}:${what}`

  /** Compares the place with the one that was connected. What a person agreed to for one place does not count for another. */
  function compare(link: Link, place: Place): string | null {
    const name = nameOf(link)
    if (place.id !== link.place) return `${link.name} on ${name} is another repository now than the one that you connected. Nothing is read from it or written to it. Connect the right one again.`
    if (place.owner.toLowerCase() !== link.owner.toLowerCase()) return `${link.name} on ${name} belongs to ${place.owner} now and is called ${place.name}. Nothing is written there until you switch it on again.`
    if (place.public && link.public === 0) return `${place.name} on ${name} is public now: everybody can read it. Nothing is written there until you have looked at the texts and switched it on again.`
    return null
  }
  /** Gives the place, or throws a Stop when nothing may be written there. */
  async function check(link: Link, tracker: Tracker): Promise<Place> {
    const place = await tracker.place(), asks = compare(link, place)
    if (asks) {
      const wrote = link.remarks || link.issues || store.asked(link).length > 0, other = place.id !== link.place
      store.askNoMore(link)
      store.setLink(link, { remarks: 0, issues: 0, ...(other ? { reads: 0 as const } : { name: place.name, url: place.url }), ...(wrote || other ? { asks } : {}) })
      if (wrote || other) o.tell?.({ news: news(link, "asks"), project: link.project, kind: "asks", says: asks, fix: "Look at the settings for GitHub and decide." })
      // Without a writing switch there is nothing to ask. The new owner and that it is public are simply how it is.
      else store.setLink(link, { owner: place.owner, public: place.public ? 1 : 0 })
      throw new Stop(asks, !other)
    }
    // Another name under the same owner is the same place. A place that is private now is safer than before.
    if (place.name !== link.name || place.url !== link.url || (!place.public && link.public === 1)) store.setLink(link, { name: place.name, url: place.url, public: place.public ? 1 : 0 })
    const held = place.archived ? `${place.name} is an archive on ${nameOf(link)}, so nothing can be written there.` : !place.issues ? `${place.name} takes no issues: they are switched off on ${nameOf(link)}.` : null
    if (held !== link.held) store.setLink(link, { held, ...(held ? {} : { write_next: 0 }) })
    if (held) throw new Stop(held, place.issues)
    return place
  }

  /** What went wrong while a person waits for it, as an answer. */
  async function asked<T>(tracker: string, work: () => Promise<T>): Promise<T> {
    insist(tracker)
    try { const done = await work(); heard(tracker); return done } catch (error) {
      const found = troubleIn(error)
      if (!found) throw error
      if (found.problem === "rate") {
        hush(tracker, found.retryAt, 60_000)
        return no("slow-down", found.message, { retry: Math.ceil(limited(tracker) / 1000) })
      }
      return ["unreachable", "lost", "invalid"].includes(found.problem) ? no("outside-silent", found.message) : no("refused", found.message, { at: found.problem === "auth" ? "key" : "place" })
    }
  }
  /** Tries the key, and says what is wrong with it before anything is kept. */
  async function look(link: Pick<Link, "project" | "tracker" | "name" | "key" | "by_name">, evenSo: boolean): Promise<Place> {
    const tracker = open(link, "A person connected it"), place = await tracker.place()
    if (place.issues) await tracker.mayRead()
    if (place.tooMuch.length && !evenSo) no("refused", `This key opens far more than the issues of ${place.name}. Whoever gets hold of it can ${listed(place.tooMuch)}. Make a key that is for ${place.name} alone and may read and write its issues, and nothing else.`, { at: "key", now: { tooMuch: place.tooMuch } })
    return place
  }

  const own: Pick<GitHub, "connect" | "rekey" | "end"> = {
    async connect(project, { tracker = "github", place: said, key, evenSo = false }, by) {
      const who = person(by, "connects a project to a place outside"), kind = Object.hasOwn(trackers, tracker) ? trackers[tracker]! : no("wrong", `This version of Daychain knows no ${tracker}.`, { at: "tracker" })
      const name = kind.placeIn(said) ?? no("wrong", `Give the address of the repository, for example "garden/shop".`, { at: "place" }), old = store.link(project)
      if (old) no("settled", `This project is connected to ${old.name}. End that first.`, { now: show(old) })
      const place = await asked(tracker, () => look({ project, tracker, name, key, by_name: who.name }, evenSo))
      const other = store.links().find(link => link.tracker === tracker && link.place === place.id)
      if (other) no("not-now", `${place.name} is connected to the project ${other.project} already. Two projects would write everything there twice.`, { at: "place" })
      if (store.link(project)) no("settled", "This project was connected a moment ago.")
      const before = store.before(project, place.id)
      store.putLink({
        project, tracker, place: place.id, name: place.name, owner: place.owner, url: place.url, public: place.public ? 1 : 0, key, too_much: JSON.stringify(place.tooMuch), made: now(), by_id: who.id, by_name: who.name, ended: null, reads: 0, remarks: 0, issues: 0,
        // The same marks as before, or every comment that stands there would be changed for nothing.
        salt: before?.salt ?? randomBytes(16).toString("hex"), cursor: before?.cursor ?? "", asks: null, held: null, looked: null, read_next: 0, read_fails: 0, read_why: null, write_next: 0, write_fails: 0, write_why: null,
      })
      return show(here(project))
    },
    async rekey(project, { key, evenSo = false }, by) {
      const who = person(by, "gives another key"), link = here(project), place = await asked(link.tracker, () => look({ ...link, key }, evenSo))
      if (place.id !== link.place) no("not-now", compare(link, place)!)
      // The account of the new key is that of whoever gave it.
      store.setLink(link, { key, too_much: JSON.stringify(place.tooMuch), by_id: who.id, by_name: who.name, read_next: 0, write_next: 0 })
      worked(link)
      return show(here(project))
    },
    end(project, by) {
      person(by, "ends a connection")
      const link = here(project)
      store.askNoMore(link)
      store.setLink(link, { ended: now(), reads: 0, remarks: 0, issues: 0, asks: null })
      for (const what of ["asks", "read", "write", "wait"]) o.clear?.(news(link, what))
    },
  }
  return { here, open, news, compare, check, asked, look, limited, hush, insist, heard, own }
}
export type Places = ReturnType<typeof openPlaces>
