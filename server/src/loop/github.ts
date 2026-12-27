// The window on GitHub. The list of improvements works without it and decides everything; here issues come in as reports, and what the list lets out
// goes there. Three switches, each off until a person turns it on, and each for one repository that is known by its number and not by its name:
//
//   reads     issues become reports
//   remarks   one comment of ours under each issue, changed in place, and closing with proof
//   issues    improvements that were found here become issues, at most three a day
//
//   github-tracker.ts  the seam: what any tracker has to offer. Linear, GitLab or Jira would be one more file and one line in TRACKERS below
//   github-hub.ts      GitHub behind that seam      github-take.ts   issues in        github-give.ts   texts out
//   github-words.ts    every text that goes out     github-store.ts  the tables       github-README.md  the rules, and where GitHub says them
//   github-place.ts    the connection itself        github-switch.ts previews and switches                      github-pass.ts    what goes on by itself
//
// While every switch is off, nothing is asked and nothing is sent, except when a person connects a repository or looks at a preview.

import type { Database } from "bun:sqlite"
import { no } from "../no"
import type { Id, Millis } from "../protocol"
import { type Coming, createGive, type Staying } from "./github-give"
import { gitHub, MESSAGE_MOST } from "./github-hub"
import { openPass } from "./github-pass"
import { openPlaces, person } from "./github-place"
import { type Link, openGitHubStore, type Out, type Switch } from "./github-store"
import { openSwitches } from "./github-switch"
import { createTake } from "./github-take"
import type { TrackerKind } from "./github-tracker"
import type { Loop } from "./loop"
import { DAY, ISSUES_A_DAY, READ_SOONEST_MS } from "./numbers"
import type { Who } from "./types"

export type { Coming, Staying, Switch }
/** Something that a person has to hear once. `asks`: something was switched off, and only a person switches it on again. */
export type TrackerNews = { news: string; project: Id; kind: "asks" | "trouble"; says: string; fix: string | null }

export type GitHubOptions = {
  /** The database in which the list of improvements is. */
  db: Database
  loop: Loop
  /** The key with this name, for this project. From the vault each time it is used, so that a new one counts at once. Throws when there is none. */
  key?: (project: Id, name: string) => Promise<string>
  /** Better than `key`: the request goes out through the vault, which puts the key in. Then nothing here ever holds it. */
  send?: (project: Id, name: string, request: Request) => Promise<Response>
  /** The keys with which messages for this project are signed: the present one, and for a day the one before. */
  secrets?: (project: Id) => Promise<string[]>
  /** Which person here has this account, when somebody has said so and that person may decide about improvements. */
  person?: (tracker: string, account: string) => { id: Id; name: string } | null
  /** For the record of what left this computer. */
  left?: (left: { project: Id; host: string; why: string; allowedBy: string; bytes: number }) => void
  tell?: (news: TrackerNews) => void
  /** It is over: the same `news` as before. */
  clear?: (news: string) => void
  trouble?: (project: Id, line: string) => void
  now?: () => Millis
  /** How often it looks whether something is due. Null: only when tick() is called. */
  everyMs?: number | null
  /** For tests. */
  trackers?: Record<string, TrackerKind>
  pause?: (ms: number) => Promise<void>
}

/** How things stand with one connection, for the page with its settings. */
export type Connection = {
  project: Id
  tracker: string
  name: string
  url: string
  public: boolean
  /** The name of the key, never the key. */
  key: string
  by: string
  since: Millis
  switches: Record<Switch, boolean>
  /** Set when the writing was switched off by itself: what a person has to decide. */
  asks: string | null
  /** What does not work now. */
  trouble: string | null
  /** What the key opens beyond this repository. */
  tooMuch: string[]
  looked: Millis | null
  issues: { known: number; waiting: number }
  /** So many texts may still go out in this hour, and so many issues in this day. */
  left: { texts: number; issues: number }
  /** Issues of which a person should know something, with the reason. `stopped`: nothing is written there until somebody says so. */
  notes: { issue: number; url: string; stopped: boolean; says: string }[]
}
export type Preview = {
  switch: "remarks" | "issues"
  name: string
  public: boolean
  /** The first five texts, letter for letter as they would go out. */
  first: Coming[]
  /** How many there are in all. */
  all: number
  /** Made up, when there is nothing to show yet. */
  example: Coming | null
  staying: Staying[]
  /** To be given back when the switch is turned on, so that nobody agrees to something else than what they saw. */
  seen: string
}
/** One issue of the connected place. `says`: what a person should know of it. */
export type Known = { number: number; improvement: number | null; url: string; open: boolean; ours: boolean; /** Our comment as it stands there. */ remark: string | null; says: string | null }
/** One text that left, or was about to. */
export type Text = { id: number; what: Out["what"]; tracker: string; name: string; issue: number | null; url: string; title: string; text: string; at: Millis; state: Out["state"]; says: string }

export interface GitHub {
  /** Null: the project is connected to nothing. */
  get(project: Id): Connection | null
  /** Looks at the repository with this key and remembers its number. Turns nothing on. `evenSo`: also with a key that opens more than it has to. */
  connect(project: Id, o: { tracker?: string; place: string; key: string; evenSo?: boolean }, by: Who): Promise<Connection>
  /** Another key for the same repository, or the same one after its rights were changed. */
  rekey(project: Id, o: { key: string; evenSo?: boolean }, by: Who): Promise<Connection>
  /** Nothing comes in and nothing goes out any more. What was written there stays there. */
  end(project: Id, by: Who): void
  preview(project: Id, which: "remarks" | "issues"): Promise<Preview>
  /** The one text with which this improvement would become an issue, whatever the switches say. */
  previewOf(number: number): Promise<{ improvement: number; name: string; public: boolean; title: string; text: string; seen: string }>
  /** A person wants this one as an issue. It counts towards the three of a day. `seen`: from previewOf. */
  post(number: number, o: { seen: string }, by: Who): Promise<Connection>
  /** The issues that are known here, the newest first. */
  issues(project: Id): Known[]
  /** Looks at once at what changed there, and writes what is due. */
  look(project: Id): Promise<Connection>
  /** `seen`: from the preview, for the two switches that write. `days`: only issues that changed in so many days come in. Without it, all open ones. */
  turn(project: Id, which: Switch, on: boolean, o: { seen?: string; days?: number }, by: Who): Promise<Connection>
  /** Every text that went out for this improvement, the oldest first. Also after the connection has ended. */
  texts(number: number): Text[]
  /** A person saw the note about this issue. Our comment is written there again, over what somebody else made of it. */
  again(project: Id, issue: number, by: Who): Connection
  /** A message from the tracker. Answers at once: it is only a nudge to look. */
  message(project: Id, headers: Headers, body: Uint8Array): Promise<{ status: 202 | 401 | 404 | 413; says: string }>
  /** Everything that is due, once. Two at a time are one. */
  tick(): Promise<void>
  /** The project is taken off the list: everything about it here goes, also the texts. What stands on GitHub stays there. */
  forget(project: Id): void
  close(): Promise<void>
}

export function openGitHub(o: GitHubOptions): GitHub {
  const { loop } = o, now = o.now ?? Date.now, store = openGitHubStore(o.db), TRACKERS: Record<string, TrackerKind> = o.trackers ?? { github: gitHub() }
  const pause = o.pause ?? ((ms: number) => Bun.sleep(ms))
  const kindOf = (link: Pick<Link, "tracker">): TrackerKind => TRACKERS[link.tracker] ?? no("not-built", `This version of Daychain knows no ${link.tracker}.`)
  const nameOf = (link: Pick<Link, "tracker">): string => TRACKERS[link.tracker]?.name ?? link.tracker
  const take = createTake({ store, loop, now, name: nameOf, person: o.person ?? (() => null) }), give = createGive({ store, loop, take, now, pause, kindOf })

  function show(link: Link): Connection {
    const rows = store.rows(link)
    return {
      project: link.project, tracker: link.tracker, name: link.name, url: link.url, public: link.public === 1, key: link.key, by: link.by_name, since: link.made,
      switches: { reads: link.reads === 1, remarks: link.remarks === 1, issues: link.issues === 1 }, asks: link.asks, trouble: link.read_why ?? link.write_why ?? link.held, tooMuch: JSON.parse(link.too_much) as string[], looked: link.looked,
      issues: { known: rows.length, waiting: rows.filter(({ improvement }) => improvement === null).length },
      left: { texts: Math.max(0, give.left(link)), issues: Math.max(0, ISSUES_A_DAY - store.sentSince(link, now() - DAY, "issue")) },
      notes: rows.flatMap(({ number, url, stopped, note }) => (stopped ?? note ? [{ issue: number, url, stopped: stopped !== null, says: (stopped ?? note)! }] : [])),
    }
  }

  const places = openPlaces({ o, store, now, kindOf, nameOf, trackers: TRACKERS, show, worked: link => { for (const which of ["read", "write"] as const) goes.worked(link, which) } })
  const goes = openPass({ o, store, take, give, places, now, nameOf }), soon = (): void => { if (goes.alone) void goes.tick() }, { here } = places

  return {
    get: project => { const link = store.link(project); return link && show(link) },
    ...places.own,
    ...openSwitches({ o, store, loop, give, places, now, show, soon }),
    issues(project) {
      const link = here(project)
      return store.rows(link).toReversed().map(row => ({ number: row.number, improvement: take.numberOf(link, row), url: row.url, open: row.open === 1, ours: row.ours === 1, remark: row.said, says: row.stopped ?? row.note }))
    },
    async look(project) {
      const link = here(project)
      if (!(link.reads || link.remarks || link.issues)) no("not-now", "Nothing is switched on for this place, so there is nothing to look at.")
      // A key that was refused is worth another try when a person asks for it. So is a tracker that asked to wait, once: it can have asked for far too much.
      places.insist(link.tracker)
      store.setLink(link, { read_next: 0, write_next: 0 })
      await goes.tick()
      return show(here(project))
    },
    texts(number) {
      const found = loop.get(number)
      const SAYS: Record<Out["state"], string> = { sent: "It was sent, and nobody knows yet whether it arrived.", there: "It stands there, or something newer took its place.", never: "It never arrived.", refused: "It was refused." }
      return [number, ...(found?.parts ?? [])].flatMap(one => store.texts(one)).sort((a, b) => a.id - b.id).map(({ id, what, place, project, issue, url, title, text, at, state, why }) => {
        const link = store.before(project, place)
        return { id, what, tracker: link?.tracker ?? "", name: link?.name ?? "", issue, url, title, text, at, state, says: [SAYS[state], why].filter(Boolean).join(" ") }
      })
    },
    again(project, issue, by) {
      person(by, "says that we write there again")
      const link = here(project), row = store.row(link, issue) ?? no("not-found", `Issue ${issue} is not known here.`, { at: "issue" })
      // What stands there now is taken as the starting point, so the next text goes over it. A comment that was removed is written anew.
      store.setRow(row, { stopped: null, note: null, ...(row.stopped?.startsWith("Somebody removed") ? { remark: null, said: null } : { over: 1 }) })
      return show(here(project))
    },

    async message(project, headers, body) {
      const link = store.link(project)
      if (!link || !(link.reads || link.remarks || link.issues)) return { status: 404, says: "Nothing is expected here." }
      if (body.byteLength > MESSAGE_MOST) return { status: 413, says: "The message is too long." }
      const found = kindOf(link).nudge({ headers, body, secrets: (await o.secrets?.(project)) ?? [], place: link.place })
      if (found.is === "refused") return { status: 401, says: found.why }
      const once = loop.once("github", `${link.place}:${found.delivery}`, () => {
        if (found.is !== "look") return
        if (found.issue !== null) { const row = store.row(link, found.issue); if (row) store.setRow(row, { due: 1 }) }
        // Not sooner than a limit allows, and not more often than every ten seconds.
        if (link.read_fails === 0) store.setLink(link, { read_next: Math.max((link.looked ?? 0) + READ_SOONEST_MS, Math.min(link.read_next, now())), ...(found.place ? { write_next: 0 } : {}) })
      })
      if (once.first && found.is === "look") soon()
      return { status: 202, says: found.is === "ignored" ? found.why : once.first ? "Taken." : "Taken before." }
    },

    tick: goes.tick,
    forget: project => store.together(() => store.forget(project)),
    close: goes.close,
  }
}
