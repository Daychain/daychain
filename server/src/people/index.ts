// Who is here. Everything else in the service asks this and never the tables: who a sign-in belongs to, what this person may do, and whose turn it is.

import { lstatSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import type { HumanClass } from "../../../shell/connect/contract/client-contract"
import { record } from "../audit"
import { authenticate, bearer, type SignedIn, tokenLive } from "../auth"
import { factoryKey } from "../doors/identity"
import type { Log, People, SettingsNow } from "../parts"
import type { Id, Millis, Role } from "../protocol"
import type { Store } from "../store"
import { HERE_KEY, nameFault, openBook, type By, type Left, type SignedOutHere } from "./book"
import { peopleHandlers } from "./operations"
import { createPresence, type Presence } from "./presence"
import { type Asked, HUMAN, lower, mayAnswer, needs } from "./roles"

export type PeopleHere = People & {
  book: ReturnType<typeof openBook>
  presence: Presence
  /** Whoever holds this secret, with everything a route needs. */
  signedIn(token: string | null): SignedIn | null
  /** The same sign-in with the role it has now. For what stays open for hours. */
  fresh(who: SignedIn): SignedIn
  /** Whether a sign-in still lets somebody in. */
  stillIn(device: Id): boolean
  /** What this sign-in may do now, in the factory or in one project. */
  roleOf(who: Pick<SignedIn, "person" | "role">, project?: Id | null): Role
  /** Ends sign-ins, their open screens and their open invites in one step. */
  signOut(device: Id, alsoWhatItAdded: boolean): SignedOutHere & { streamsEnded: number }
  remove(person: Id, by: By, to?: Id | null): Left & { programs: number }
  /** The kinds of decision this sign-in may answer. */
  decides(who: Pick<SignedIn, "person" | "role">): HumanClass[]
  mayAnswer(who: Pick<SignedIn, "person" | "role">, project: Id, question: Id, item: Asked): boolean
  /** Whose turn it is, in words and as ids. */
  turnOf(project: Id, question: Id, item: Asked): { says: string; people: Id[] }
  /** Called after sign-ins ended, with their ids and the person when that one left. For what keeps something open of its own, as api/ does. */
  onEnded(hear: (ended: { devices: Id[]; person: Id | null }) => void): void
  /** Why nobody can be called so. api/ asks it for programs. */
  nameFault(name: string): string | null
  /** Ends the programs of a person who left. service.ts sets it when api/ is there. */
  endPrograms: ((person: Id) => number) | null
}

export function openPeople(o: { store: Store; now?: () => Millis; home?: string; settings?: SettingsNow; log?: Log }): PeopleHere {
  const now = o.now ?? Date.now, { store, log } = o
  const book = openBook(store, now), presence = createPresence(), hearers = new Set<(ended: { devices: Id[]; person: Id | null }) => void>()

  /** Everything that has to stop when sign-ins end, at once and not with the next sign of life. */
  const ended = (devices: Id[], person: Id | null): number => {
    const streams = presence.end(devices, "signed-out")
    if (devices.length || person) for (const hear of hearers) hear({ devices, person })
    return streams
  }
  const listOf = (names: string[]): string => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} or ${names.at(-1)}`)

  const here: PeopleHere = {
    book, presence, nameFault, endPrograms: null,
    signedIn: token => authenticate(store, token, now()),
    byToken(token) {
      const who = authenticate(store, bearer(`Bearer ${token}`), now())
      return who && { person: { id: who.person, name: who.user, role: who.role }, signIn: who.id, surface: who.surface === "desktop" ? "app" : who.surface }
    },
    get: id => { const person = book.get(id); return person && { id: person.id, name: person.name, role: person.role } },
    all: () => book.people().map(({ id, name, role }) => ({ id, name, role })),
    owners: () => book.owners().map(({ id, name }) => ({ id, name })),
    fresh(who) {
      const now = store.sql.one<{ role: Role }>("SELECT role FROM token WHERE id=? AND revoked=0", who.id), person = book.get(who.person)
      return { ...who, role: now && person ? lower(now.role, person.role) : "viewer" }
    },
    stillIn: device => tokenLive(store, device, now()),
    roleOf: (who, project = null) => (project === null ? who.role : inProject(who, project)),
    signOut(device, added) {
      const out = book.signOut(device, added)
      return { ...out, streamsEnded: ended(out.devices, null) }
    },
    remove(person, by, to = null) {
      const left = book.remove(person, by, to)
      ended(left.devices, person)
      return { ...left, programs: here.endPrograms?.(person) ?? 0 }
    },
    decides: who => HUMAN.filter(kind => mayAnswer({ id: who.person, role: who.role }, { class: kind, body: "" }, { kind: book.deciders(kind), item: null, right: false })),
    mayAnswer: (who, project, question, item) => mayAnswer({ id: who.person, role: here.roleOf(who, project) }, item, book.named(project, question, item.class)),
    turnOf(project, question, item) {
      const named = book.named(project, question, item.class), least = needs(item), all = book.people()
      const may = (id: Id) => mayAnswer({ id, role: book.role(id, project)! }, item, named)
      if (named.item && may(named.item)) return { says: book.get(named.item)!.name, people: [named.item] }
      const asked = named.kind.filter(may)
      if (asked.length) return { says: listOf(asked.map(id => book.get(id)!.name)), people: asked }
      const able = all.filter(person => may(person.id))
      return { says: least === "owner" ? "an owner" : "a member", people: able.map(person => person.id) }
    },
    onEnded: hear => void hearers.add(hear),
    signInHere: (file, want) => signInHere(file, want),
    handlers: {},
    close: () => presence.endAll("stopping"),
  }
  here.handlers = peopleHandlers(here, { store, now, name: () => o.settings?.now().name ?? "Daychain", link: () => { const address = o.settings?.now().address; return address && o.home ? { address, key: factoryKey(o.home).key } : null } })
  return here

  /** A sign-in that was limited on purpose stays limited in every project. */
  function inProject(who: Pick<SignedIn, "person" | "role">, project: Id): Role {
    const person = book.get(who.person), role = book.role(who.person, project)
    if (!person || !role) return "viewer"
    return who.role === person.role ? role : lower(who.role, role)
  }

  function signInHere(file: string, want: "on" | "off"): "kept" | "new" | "replaced" | "none" {
    const was = store.get(HERE_KEY)
    if (want === "off") {
      if (was && book.getDevice(was)) here.signOut(was, false)
      store.unset(HERE_KEY)
      rmSync(file, { force: true })
      return "none"
    }
    if (was && safe(file)) {
      const who = here.signedIn(bearer(`Bearer ${readFileSync(file, "utf8").trim()}`))
      // It is only right when it is the one that was made for this file, and an owner's.
      if (who?.id === was && who.role === "owner") return "kept"
    }
    return store.transaction(() => {
      // Whoever starts the service writes the end of the one before into the record.
      if (was && book.getDevice(was)) here.signOut(was, false)
      const { person } = book.firstOwner(nameHere())
      const made = book.addDevice(person.id, { name: "Desktop app", surface: "desktop", way: "here", login: null }, null)
      const fresh = `${file}.${crypto.randomUUID()}`
      try {
        writeFileSync(fresh, `${made.token}\n`, { mode: 0o600, flag: "wx" })
        renameSync(fresh, file)
      } finally {
        rmSync(fresh, { force: true })
      }
      store.set(HERE_KEY, made.device.id)
      record(store, { actor: "system", via: "system", action: "device.add", target: made.device.id, detail: `The app on this computer, for ${person.name}.` }, now())
      log?.add("info", "people", was ? "The app on this computer has a new sign-in." : "The app on this computer has a sign-in.")
      return was ? "replaced" : "new"
    })
  }
}

/** Only a file of this user that nobody else can read. A link could point at anything. */
function safe(file: string): boolean {
  try {
    const found = lstatSync(file)
    return found.isFile() && (found.mode & 0o077) === 0 && found.uid === process.getuid!()
  } catch {
    return false
  }
}
/** What the first owner of a computer is called until somebody says otherwise. */
const nameHere = (): string => (process.env.USER ?? "").trim() || "owner"
