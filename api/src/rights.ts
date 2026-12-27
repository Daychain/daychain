// Whether somebody may do something. The seven steps are those of the contract, always in that order, and nothing in them depends on what the
// caller says about itself. It is worked out again for every call, from the rights as they are at that moment.

import { SETS, WORK, type CallAt, type Caller, type Grant, type Id, type May, type MayI, type Millis } from "../contract"
import { isBuilt, isName, needs, operation, operationNames, PUBLIC, waitsFor, type Name, type Role } from "../operations"
import type { At, Own, Owns } from "./kit"
import type { Programs } from "./programs"
import { Refused } from "./refuse"
import { listed, quote, span } from "./words"

const ROLES: readonly Role[] = ["viewer", "member", "owner"]
export const enough = (has: Role, needed: Role): boolean => ROLES.indexOf(has) >= ROLES.indexOf(needed)
export const lower = (a: Role, b: Role): Role => (enough(a, b) ? b : a)
const aRole = (role: Role): string => (role === "owner" ? "an owner" : `a ${role}`)

/** What a program needs to know where it stands. Several calls in one are nothing by themselves: every one of them has its own right. */
const ALWAYS: readonly Name[] = ["me.get", "operations.find", "operations.get", "operations.export", "factory.health", "asks.get", "asks.withdraw", "calls.get", "calls.read", "calls.run"]
/** What gives rights or takes them away. A proof counts for one of these and not for the next. */
export const givesRights = (name: Name): boolean => /^(programs|people|tokens|invites|proofs)\./.test(name)
/**
 * Why a decision needs its own yes each time, also when the person showed a moment ago that they are there. Null: an ordinary one, for which that is
 * enough. This is the only place that knows it: the list in docs/api.md is made of it, and the windows show the sentence.
 */
export function always(name: Name): string | null {
  const it = operation(name)
  return it.final ? "It cannot be taken back." : it.outside ? "It leaves the factory." : givesRights(name) ? "It gives rights or takes them away." : null
}

const inSet = (set: string, name: Name): boolean => {
  const it = operation(name)
  if (it.person?.ask === false) return false
  if (set === "run" || it.effect === "reads") return true
  return set === "work" && WORK.some(start => (start.endsWith(".") ? name.startsWith(start) : name === start))
}
/** Whether these rights have this operation in them. `role`, projects and limits are looked at apart from it. */
export const covers = (grant: Pick<Grant, "may">, name: Name): boolean => ALWAYS.includes(name) || grant.may.some(may => (Object.hasOwn(SETS, may) ? inSet(may, name) : may === name && operation(name).person?.ask !== false))

/** One operation that was given by its name counts for what it is, whatever the program may do otherwise. The role of its person is looked at before this. */
export const highEnough = (grant: Pick<Grant, "role" | "may">, name: Name): boolean => enough(grant.role, operation(name).role) || grant.may.includes(name)

/** True when `a` gives nothing that `b` does not give as well. */
export function less(a: Grant, b: Grant): boolean {
  const within = (one: number | null, other: number | null): boolean => other === null || (one !== null && one <= other), sets = Object.keys(SETS)
  // A set grows with later versions, a list of names does not. So a set is only within an equal or larger set.
  const widest = (grant: Grant): number => Math.max(...grant.may.map(may => sets.indexOf(may)))
  const hours = (): boolean => {
    const mine = a.limits.hours, theirs = b.limits.hours
    if (!theirs) return true
    if (!mine) return false
    if (!mine.days.every(day => theirs.days.includes(day))) return false
    return (mine.from === theirs.from && mine.to === theirs.to) || (theirs.from <= theirs.to && mine.from <= mine.to && mine.from >= theirs.from && mine.to <= theirs.to)
  }
  return enough(b.role, a.role) && a.ends <= b.ends && (b.projects === null || (a.projects !== null && a.projects.every(id => b.projects!.includes(id))))
    && within(a.limits.usdPerDay, b.limits.usdPerDay) && within(a.limits.usdPerGoal, b.limits.usdPerGoal) && within(a.limits.goalsPerDay, b.limits.goalsPerDay) && a.limits.callsPerMinute <= b.limits.callsPerMinute && hours()
    && a.may.every(name => !isName(name) || highEnough(b, name)) && widest(a) <= Math.max(widest(b), -1) && operationNames.every(name => !covers(a, name) || covers(b, name))
}

/** Null inside the hours. Otherwise how long it is until the next time. */
export function outsideHours(hours: Grant["limits"]["hours"], now: Millis): Millis | null {
  if (!hours) return null
  const minutes = (text: string): number => Number(text.slice(0, 2)) * 60 + Number(text.slice(3)), from = minutes(hours.from), to = minutes(hours.to)
  const inside = (at: Millis): boolean => {
    const d = new Date(at), day = d.getDay() || 7, minute = d.getHours() * 60 + d.getMinutes()
    if (from <= to) return hours.days.includes(day) && minute >= from && minute < to
    // Over midnight: the part after it belongs to the day before.
    return (hours.days.includes(day) && minute >= from) || (hours.days.includes(day === 1 ? 7 : day - 1) && minute < to)
  }
  if (inside(now)) return null
  for (let ahead = 60_000 - (now % 60_000); ahead <= 8 * 24 * 3_600_000; ahead += 60_000) if (inside(now + ahead)) return ahead
  return 7 * 24 * 3_600_000
}

export const projectOf = (input: unknown): Id | null => { const project = (input as { project?: unknown } | null)?.project; return typeof project === "string" ? project : null }
export const seesProject = (caller: Caller, project: Id): boolean => (caller.kind === "person" ? true : caller.kind === "program" && (caller.program.grant.projects === null || caller.program.grant.projects.includes(project)))
/** The projects that a program was given, when those are not all. Null: whoever calls sees every project. */
export const onlySome = (caller: Caller): readonly Id[] | null => (caller.kind === "program" ? caller.program.grant.projects : null)
/** What an owner decides about the whole factory. A program that was given only some projects asks first, whatever it may do in those. */
const isWide = (caller: Caller, name: Name): boolean => { const it = operation(name); return onlySome(caller) !== null && it.effect === "changes" && it.role === "owner" && !it.in.properties?.project && !givesRights(name) }
/** What a program calls a person has to say yes to, because its own rights end before it. */
export const isOver = (caller: Caller, name: Name): boolean => caller.kind === "program" && (!highEnough(caller.program.grant, name) || isWide(caller, name))

export type No = Extract<May, { no: unknown }> & { retry?: number; next?: string }
export type Rights = {
  /** Steps 1 to 4. Null when nothing is in the way. */
  allowed(caller: Caller, name: Name, input: unknown, at: CallAt): No | null
  /** Steps 5 to 7. */
  settled(caller: Caller, name: Name, input: unknown, at: At): Promise<"yes" | "ask" | "prove" | No>
  mayI: MayI
}
export function createRights(o: {
  handlers: Owns
  /** Whether there is a handler, and whether the engine of the project can do it. */
  works(name: Name, port: CallAt["port"]): boolean
  programs: Pick<Programs, "look" | "book">
  /** Which owner, or the program's person, allowed the same request again, until a moment that is not over. Null: nobody. */
  allowedAgain(program: Id, name: Name, input: unknown): Id | null
  /** This sign-in has shown a moment ago that a person is there. */
  fresh(signIn: Id): boolean
}): Rights {
  const no = (code: No["no"], detail: string, retry?: number): No => ({ no: code, detail, ...(retry === undefined ? {} : { retry }) })

  function allowed(caller: Caller, name: Name, input: unknown, at: CallAt): No | null {
    const it = operation(name), project = projectOf(input)
    // Before anything else is said about a project: a program must not find out which ones there are.
    const hidden = caller.kind === "program" && project !== null && !seesProject(caller, project)
    if (!o.works(name, null)) return no("not-built", isBuilt(it) ? `${name} is not part of this factory.` : `${name} is not built yet. ${waitsFor(it).map(id => needs[id].says).join(" ")}`)
    if (!hidden && at.port && !o.works(name, at.port)) return at.port.rests?.() ?? no("not-built", `The engine of "${at.port.id}" cannot do ${name}. projects.get lists in \`can\` what it can do.`)
    if (caller.kind === "nobody") {
      if (!PUBLIC.includes(name)) return no("signed-out", "This needs a sign-in.")
      return it.door === "private" && !caller.here ? no("only-here", "This is answered only on the factory's own computer.") : null
    }
    if (caller.kind === "program" && it.person?.ask === false) return no("person-only", `${name} is never done for a program. ${it.person.why}`)
    if (!enough(caller.person.role, it.role)) return no("role", caller.kind === "person" ? `This needs ${aRole(it.role)}, and you are ${aRole(caller.person.role)}.` : `This needs ${aRole(it.role)}. ${quote(caller.person.name)}, for whom this program works, is ${aRole(caller.person.role)}.`)
    // A signed-in browser is a person too, and what a page can send, any script in it can.
    if (it.door === "private" && !PUBLIC.includes(name) && !(at as Partial<At>).door) return no("only-here", "This is done with the command or in the window of the app, on the factory's own computer. Never through a page.")
    if (caller.kind === "person") return null
    const { grant, name: called } = caller.program
    if (!covers(grant, name)) return { no: "not-allowed", detail: `${quote(called)} was not given ${name}.`, next: `Tell the person. An owner can give it with: daychain programs:give ${caller.program.id} ${name}. Do not look for another way around it.` }
    if (hidden) return no("not-allowed", `${quote(called)} was not given a project with this id.`)
    if (it.whole && grant.projects !== null) return no("not-allowed", `${name} is about every project of the factory, and ${quote(called)} was given only ${listed(grant.projects.map(id => quote(id, 60)))}.`)
    // Asking gives no right, so a program may ask for what is above its own role as long as its person could do it.
    if (!highEnough(grant, name) && !it.person) return no("not-allowed", `${quote(called)} works here as ${aRole(grant.role)}, and this needs ${aRole(it.role)}.`)
    if (grant.ends <= at.now) return no("not-allowed", `The time of ${quote(called)} is over.`)
    // A person's yes was given for this one thing, and at that hour.
    const wait = it.effect === "changes" && !(at as Partial<At>).ask ? outsideHours(grant.limits.hours, at.now) : null
    return wait === null ? null : no("not-allowed", `${quote(called)} may change something only from ${grant.limits.hours!.from} to ${grant.limits.hours!.to} on ${listed(grant.limits.hours!.days.map(day => ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"][day - 1]!))}. That is in ${span(wait)}.`, Math.ceil(wait / 1_000))
  }

  async function settled(caller: Caller, name: Name, input: unknown, at: At): ReturnType<Rights["settled"]> {
    const it = operation(name), own = o.handlers[name] as Own<Name> | undefined
    if (caller.kind === "nobody" || !own) return "yes"
    if (caller.kind === "program" && own.spends) {
      await o.programs.look(caller.program.id)
      try { o.programs.book(caller.program.id, await own.spends(input as never, at)).free() } catch (error) { if (error instanceof Refused && error.code === "limit") return no("limit", error.message, error.retry); throw error }
    }
    const over = isOver(caller, name)
    const proves = typeof own.proves === "function" ? own.proves(input as never, at) : own.proves
    if (!it.person || proves) return over ? "ask" : "yes"
    if (caller.kind === "person" && it.person.proof === false) return "yes"
    const decided = over || !it.person.when || (await own.decides?.(input as never, at) ?? null) !== null
    if (!decided) return "yes"
    if (caller.kind === "program") { const by = o.allowedAgain(caller.program.id, name, input); if (by === null) return "ask"; at.again = by; return "yes" }
    return !always(name) && o.fresh(caller.signIn) ? "yes" : "prove"
  }

  return { allowed, settled, mayI: async (caller, name, input, at) => allowed(caller, name, input, at) ?? settled(caller, name, input, { from: "", door: false, body: null, ask: null, budget: null, fetches: false, key: null, once: null, still: () => caller, ...at }) }
}
export const createMayI = (o: Parameters<typeof createRights>[0]): MayI => createRights(o).mayI
