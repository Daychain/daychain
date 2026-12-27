// The shapes of the client contract, made from what the service keeps. Each depends on who asks: whose turn something is, and what this person may do.

import { createHash } from "node:crypto"
import {
  type Attention, type ChatMessage, type ChatSession, type FactoryInfo, type HoldReason, type HumanClass, LIFTED_BY, type Me, type Proposal, type Seen, type Summary, type Trouble, type Workstream,
} from "../../../shell/connect/contract/client-contract"
import { operation, operationNames } from "../../../api/operations"
import type { SignedIn } from "../auth"
import type { Inside } from "../http/types"
import type { TroubleNow } from "../parts"
import { isOffered } from "../orchestrator/hands"
import { allows, isHuman, needs } from "../people/roles"
import type { Attention as Item, ChatMessage as Said, ChatSession as Talk, Id, ProposalKind, Proposal as Wish, Workstream as Project } from "../protocol"
import { holdsOf } from "./holds"

/** Over exactly what a person sees. JSON keeps the parts apart, so that no text can pass for two others. */
export const seenOf = (...shown: unknown[]): Seen => createHash("sha256").update(JSON.stringify(shown)).digest("base64url")
export const seenItem = (item: Pick<Item, "title" | "body" | "options">): Seen => seenOf(item.title, item.body, item.options.map(({ id, label, detail }) => [id, label, detail]))
const seenWish = (wish: Wish): Seen => seenOf(wish.kind, wish.title, wish.detail, wish.text)
const KINDS: ProposalKind[] = ["pause", "resume", "idea", "direct"]
/** Everything that can stand on a card, for an owner and for whoever works here. A member says yes only to what came of their own words. */
const CARDS = operationNames.filter(name => operation(name).effect === "changes" && isOffered(name)), FOR_MEMBERS = CARDS.filter(name => operation(name).role === "member")

/** For an app, whose own words go with `kind`. The factory's sentence never holds a command. */
export const toTrouble = ({ kind, what, next, since, fixes }: TroubleNow): Trouble => ({ kind, what, next, since, fixes: fixes === "person" ? "operator" : "factory" })

export type Shapes = ReturnType<typeof shapes>
export function shapes(inside: Inside) {
  const { o, store, people, now } = inside, { all, one } = store.sql

  function attention(item: Item, who?: SignedIn): Attention {
    const answered = one<{ answered: Attention["answered"] }>("SELECT answered FROM attention WHERE id=?", item.id)?.answered ?? null
    const aside = who && o.notices?.asideOf(who.person, item.id)
    return {
      ...item, class: item.class as HumanClass, kind: item.kind === "engine" ? "question" : item.kind, seen: seenItem(item), needs: needs(item),
      waitsOn: item.resolved === null ? people.turnOf(item.workstream, item.id, item).says : "", answered: item.resolved === null ? null : (answered ?? "saved"),
      // One field more than the contract has: this person put it aside, until then or until it is taken back.
      ...(aside && { aside }),
    }
  }
  /** What agents settle and what nobody can decide never comes to a person. */
  const attentions = (items: Item[], who?: SignedIn): Attention[] => items.filter(item => isHuman(item.class)).map(item => attention(item, who))
  const workstream = (project: Project): Workstream => ({ ...project, holds: holdsOf(o, project) })

  /** Once the facts behind it changed, nobody should confirm it any more. */
  function proposal(wish: Wish, project: Id | null, askedBy: Proposal["askedBy"]): Proposal {
    const state = project === null ? null : store.workstream(project)?.state
    const stale = wish.state === "open" && ((wish.kind === "pause" && state === "paused") || (wish.kind === "resume" && state === "running"))
    return { ...wish, seen: seenWish(wish), askedBy, state: stale ? "stale" : wish.state }
  }
  /** What was written before people had ids has only a name. It is one person when exactly one here has it. */
  function named(person: Id | null, name: string | null): { id: Id; name: string } {
    const known = person ? people.book.known(person) : null, same = known || !name ? [] : people.book.people().filter(one => one.name === name)
    const found = known ?? (same.length === 1 ? same[0]! : null)
    return found ? { id: found.id, name: found.name } : { id: "", name: name ?? "somebody" }
  }
  /** Whose message a reply answers: the last one of a person before it. */
  function asker(message: Id): Proposal["askedBy"] {
    const said = store.chatAsked(message)
    return named(said?.person ?? null, said?.name ?? null)
  }
  function message(said: Said): ChatMessage {
    if (!said.proposals.length) return said as Omit<Said, "proposals"> & { proposals: [] }
    const project = store.chatSession(said.session)?.workstream ?? null, askedBy = asker(said.id)
    return { ...said, proposals: said.proposals.map(wish => proposal(wish, project, askedBy)) }
  }
  function session({ id, workstream, title, created, updated }: Talk): ChatSession {
    const owner = store.chatOwner(id)
    return { id, workstream, title, created, updated, by: named(owner.person, owner.name), shared: !store.chatRow(id)?.private }
  }

  const factory = (): FactoryInfo => {
    const settings = o.settings?.now(), own = o.own ?? {}
    return {
      key: o.identity!.key, name: settings?.name ?? "Daychain", version: o.version, zone: settings?.zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
      can: [...("unavailable" in o.orchestrator ? [] : ["chat" as const]), ...(own["projects.create"] ? ["projects.send" as const] : []), ...(own["projects.result"] ? ["projects.result" as const] : []), "since", "invites.people"],
    }
  }
  function me(who: SignedIn): Me {
    const owner = allows(who.role, "owner")
    return {
      person: { id: who.person, name: who.user, role: who.role }, device: { id: who.id, name: who.label }, factory: factory(),
      may: { confirm: owner ? [...KINDS, ...CARDS] : allows(who.role, "member") ? FOR_MEMBERS : [], chat: allows(who.role, "member"), invite: owner, devices: owner, audit: owner, projects: owner, hold: owner, protect: owner }, decides: people.decides(who),
    }
  }

  /** What waits on this one person, in one project or in all of them. What was put aside does not count until its time is over. */
  const waitsOn = (who: SignedIn, project: Id | null = null): Item[] =>
    (project === null ? store.workstreams().map(({ id }) => id) : [project]).flatMap(id => store.attention(id, true)).filter(item => isHuman(item.class) && people.mayAnswer(who, item.workstream, item.id, item) && !o.notices?.asideOf(who.person, item.id))
  /** Since when each improvement waits whose yes this person may give. */
  const improving = (who: SignedIn, project: Id | null = null): number[] =>
    (project === null ? store.workstreams().map(({ id }) => id) : [project]).flatMap(id => (allows(people.roleOf(who, id), "member") ? (o.improving?.(id)?.since ?? []) : []))
  function summary(who: SignedIn): Summary {
    const projects = store.workstreams(), mine = [...waitsOn(who).map(({ opened }) => opened), ...improving(who)], caps = projects.map(({ spend }) => spend.cap), trouble = o.troubles?.list()[0]
    return {
      waitsOnYou: mine.length, oldest: mine.length ? Math.min(...mine) : null, working: projects.reduce((sum, { working }) => sum + working, 0),
      // Without a project nothing is silent, there is only nothing to do.
      engine: projects.some(({ state }) => state === "running") ? "running" : projects.length && projects.every(({ state }) => state === "stopped" || state === "unreachable") ? "stopped" : "paused",
      spentToday: projects.reduce((sum, { spend }) => sum + spend.today, 0), dailyLimit: caps.length && caps.every(cap => cap !== null) ? caps.reduce<number>((sum, cap) => sum + cap!, 0) : null,
      trouble: trouble ? toTrouble(trouble) : null,
    }
  }

  /** What an owner can end, of all that holds a project back. */
  const liftable = (holds: HoldReason[]): HoldReason[] => holds.filter(hold => LIFTED_BY[hold] === "owner")
  return { attention, attentions, workstream, proposal, asker, message, session, factory, me, waitsOn, improving, summary, liftable, all, now }
}
