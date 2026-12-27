// Who comes in: outside programs, what they were given, their requests, and the ways in which a person shows to be there. People and their own
// sign-ins belong to the service (server/src/people) and come in through ApiOptions.service.

import { FIRST_GRANT, LIMITS, SETS, type Caller, type Grant, type Id, type Program } from "../../contract"
import type { Input, Role } from "../../operations"
import { ONCE } from "../dispatch"
import type { At, MakeOwns } from "../kit"
import { isName, operation, operationNames, type Name } from "../../operations"
import { ownId, passkeyOf } from "../proofs"
import { refuse } from "../refuse"
import { enough, less } from "../rights"
import { sha } from "../store"
import { dayOf, few, listed, quote, span, usd } from "../words"
import { paged, whoOf, will, type Trial } from "./shared"

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"], OLD_KEY_MS = 10 * 60_000, FETCH_MS = 3_600_000
const WAYS = { passkey: "a passkey", word: "a word", app: "the app" }
const NEEDS: Record<Role, string> = { viewer: "look", member: "work", owner: "do everything an owner can" }

/** A yes to something that is shown once shows it as well, and the answer to the yes is not kept with it either. */
const SHOWN_ONCE = [...new Set(Object.values(ONCE).flat())].map(field => `result.${field}`)
/** The same rights and one operation more. */
const wider = ({ grant }: Pick<Program, "grant">, call: string): Grant => (!isName(call) ? refuse("wrong", `There is no operation named ${quote(call, 60)}.`, { at: "call" }) : grant.may.includes(call) ? grant : { ...grant, may: [...grant.may, call] })
/** What rights mean, in sentences that a person reads before they say yes. */
export function rightsWords(grant: Grant): string[] {
  const { limits: { usdPerDay, usdPerGoal, goalsPerDay, callsPerMinute, hours } } = grant, sets = grant.may.filter(may => Object.hasOwn(SETS, may)), names = grant.may.filter(may => !Object.hasOwn(SETS, may))
  const wide = sets.includes("run") ? "It may do everything that is no decision of a person, and ask for the rest." : sets.includes("work") ? "It may look at everything, start and change goals and tasks, answer questions about work that it began, and write messages." : sets.includes("look") ? "It may look at everything and change nothing." : null
  const money = [usdPerDay === null ? "as much a day as the factory itself may" : `${usd(usdPerDay)} a day`, ...(usdPerGoal === null ? [] : [`${usd(usdPerGoal)} for one goal`]), ...(goalsPerDay === null ? [] : [`${few(goalsPerDay)} goals a day`])]
  return [
    ...(wide ? [wide] : []), ...(names.length ? [`${wide ? "Also" : "It may only do"}: ${names.join(", ")}.`] : []),
    `It counts as ${grant.role === "owner" ? "an owner" : `a ${grant.role}`}, so it can ${NEEDS[grant.role]}, and never more than its person.`,
    grant.projects === null ? "It sees all projects, also later ones." : `It sees ${grant.projects.length ? `only: ${grant.projects.map(id => quote(id, 60)).join(", ")}` : "no project"}.`,
    `It may use ${listed(money)}, and call ${few(callsPerMinute)} times a minute.`,
    ...(hours ? [`It may change something only from ${hours.from} to ${hours.to} on ${listed(hours.days.map(day => DAYS[day - 1]!))}.`] : []),
    `This ends on ${dayOf(grant.ends)} by itself.`,
  ]
}
/** The same sentences when it is asked and when somebody says yes, or the yes would count for nothing. */
export function letIn(input: Input<"programs.create">, says: string | null): Trial {
  const { trusts } = input
  return will([
    says === null ? `Lets a new program in${input.name ? ` under the name ${quote(input.name)}` : ""}, which works for you.` : `Lets in a program that calls itself ${quote(says, 200)}. Anybody can call themselves that. It works for whoever says yes here.`,
    ...(trusts ? [`It comes without a key: the workflow ${quote(trusts.workflow, 200)} of the repository ${quote(trusts.repository, 200)} on GitHub gets in${trusts.branch ? ` from the branch ${quote(trusts.branch, 200)}` : " from every branch"}.`] : []),
    ...rightsWords(input.grant),
  ])
}

export const accessOwns: MakeOwns = kit => {
  const { programs, proofs } = kit
  /** A program sees itself, a person their own, an owner all. Anything else is not there for them. */
  const sees = (caller: Caller, program: Program): boolean => (caller.kind === "program" ? program.id === caller.program.id : caller.kind === "person" && (caller.person.role === "owner" || program.for.id === caller.person.id))
  const found = (at: At, id: Id): Program => { const program = programs.get(id); return program && sees(at.caller, program) ? program : refuse("not-found", `There is no program ${quote(id, 60)} here.`) }
  const right = (grant: Grant, person: Parameters<typeof programs.fault>[1], name?: string): void => { const fault = programs.fault(grant, person, name); if (fault) refuse("wrong", fault.says, { at: fault.at }) }
  const told = (type: "program.joined" | "program.stopped", program: Program, says: string): void => void kit.events.add({ type, project: null, id: program.id, says, only: { people: [program.for.id], program: program.id } })

  return {
    "me.get": {
      async run(_, at) {
        const caller = whoOf(at.caller), all = operationNames.map(name => ({ name, may: kit.may(caller, name, null) })), { person } = caller
        return {
          kind: caller.kind, person: { ...person, added: await kit.added(person.id, at), removed: null }, program: caller.kind === "program" ? programs.get(caller.program.id) : null, device: caller.kind === "person" ? await kit.device(at) : null,
          may: all.filter(({ may }) => may === "yes").map(({ name }) => name), asks: all.filter(({ may }) => may === "makes-an-ask").map(({ name }) => name), protocol: 1,
        }
      },
    },

    "programs.list": { run: async (input, at) => paged(programs.list().filter(program => sees(at.caller, program)), input, program => program.id) },
    "programs.get": { run: async (input, at) => { const program = found(at, input.program); return { data: program, version: versionFor(program) } } },
    "programs.create": {
      async run(input, at) {
        const caller = at.caller.kind === "person" ? at.caller : refuse("person-only", "Only a person lets a program in.")
        right(input.grant, caller.person, input.name)
        const made = programs.make({ kind: input.kind, name: input.name, person: caller.person, grant: input.grant, trusts: input.trusts ? { ...input.trusts, branch: input.trusts.branch ?? null } : undefined })
        told("program.joined", made, `${made.name} was let in. It works for ${caller.person.name}.`)
        // One that waits outside fetches its sign-in itself, so nobody else ever sees it. A workflow has none to keep.
        return { data: { program: made, token: at.fetches || made.trusts ? null : programs.key(made.id) }, once: ["token"] }
      },
      async would(input, at) { if (at.caller.kind !== "nobody") right(input.grant, whoOf(at.caller).person, input.name); return letIn(input, null) },
    },
    "programs.request": {
      proves: true,
      async run(input, at) {
        const { days, ...first } = FIRST_GRANT, grant: Grant = input.grant ?? { ...first, may: [...first.may], limits: { ...first.limits }, ends: at.now + days * 86_400_000 }
        right(grant, { id: "", name: "nobody", role: "owner" })
        // Whoever has a sign-in already asks with programs.create or programs.change. This is the bell at the door.
        const wants: Input<"programs.create"> = { kind: input.kind, grant }, by = { kind: "program" as const, id: "outside", name: input.says, for: null, through: at.caller.surface === "agent" ? "agent" as const : at.caller.surface === "browser" ? "browser" as const : "command" as const }
        return kit.asks.make({ caller: { kind: "nobody", here: true, surface: at.caller.surface }, by, name: "programs.create", input: wants, if: null, project: null, needs: enough(grant.role, "member") ? grant.role : "member", trial: letIn(wants, input.says), proof: input.check })
      },
    },
    "programs.fetch": {
      proves: true,
      async run(input, at) {
        const ask = kit.asks.row(input.ask), mine = ask?.proof && ask.proof === sha(input.proof) ? ask : refuse("not-found", "There is no such request, or the value does not belong to it.")
        if (mine.state === "open" && mine.ends > at.now) refuse("not-now", "Nobody has said yes yet.", { retry: 2 })
        if (mine.state !== "yes") refuse("settled", mine.state === "no" ? "The person said no." : "The request is over. Ask again.")
        if (at.now - (mine.settled ?? 0) > FETCH_MS) refuse("gone", "The yes was more than an hour ago. Ask again.")
        const id = (JSON.parse(mine.result ?? "null") as { program?: { id?: string } } | null)?.program?.id ?? refuse("not-now", "The yes is being carried out.", { retry: 1 }), program = programs.get(id)
        if (!program || program.state !== "on") refuse("not-allowed", "This program was shut out again.")
        if (kit.store.run("UPDATE ask SET gives = 'fetched' WHERE id = ? AND gives IS NULL", mine.id) !== 1) refuse("settled", "The sign-in was fetched before. If that was not you, shut the program out with programs.stop.")
        return { data: { token: programs.key(id), program: program! }, once: ["token"] }
      },
    },
    "programs.change": {
      async run(input, at) {
        const before = found(at, input.program)
        if (at.options.if !== undefined && at.options.if !== versionFor(before)) refuse("changed", "Somebody changed these rights since you saw them.", { at: "if", now: before })
        if (before.state === "ended") refuse("not-now", `${quote(before.name)} was ended. Let it in anew with programs.create.`)
        right(input.grant, before.for)
        const after = programs.change(before.id, input.grant)
        return { data: after, version: versionFor(after) }
      },
      async would(input, at) {
        const before = found(at, input.program)
        right(input.grant, before.for)
        return will([`Gives ${quote(before.name)} these rights from now on.`, ...rightsWords(input.grant), `Until now: ${rightsWords(before.grant).join(" ")}`])
      },
      async decides(input, at) { return less(input.grant, found(at, input.program).grant) ? null : "It gives the program more than it has." },
    },
    "programs.give": {
      async run(input, at) {
        const before = found(at, input.program), grant = wider(before, input.call)
        if (before.state === "ended") refuse("not-now", `${quote(before.name)} was ended. Let it in anew with programs.create.`)
        right(grant, before.for)
        return programs.change(before.id, grant)
      },
      async would(input, at) {
        const before = found(at, input.program), grant = wider(before, input.call)
        right(grant, before.for)
        return will([`Lets ${quote(before.name)} do one thing more: ${input.call}. ${operation(input.call as Name).does}`, `Until now: ${rightsWords(before.grant).join(" ")}`])
      },
      async decides(input, at) { const { grant } = found(at, input.program); return less(wider({ grant }, input.call), grant) ? null : "It gives the program more than it has." },
    },
    "programs.renew": {
      async run(input, at) {
        const program = found(at, input.program)
        if (program.trusts) refuse("wrong", "This program comes with a workflow and has no key.")
        if (program.state === "ended") refuse("not-now", "It was ended. Let it in anew with programs.create.")
        return { data: { program, token: programs.key(program.id, OLD_KEY_MS) }, once: ["token"] }
      },
      async would(input, at) { return will(`Makes a new sign-in for ${quote(found(at, input.program).name)}. The one before works for ten more minutes.`) },
    },
    "programs.stop": {
      async run(input, at) {
        const before = found(at, input.program), after = kit.shut(before.id, input.forGood ?? false)
        if (before.state !== after.state) told("program.stopped", after, `${after.name} was shut out${after.state === "ended" ? " for good" : ""}.`)
        return after
      },
    },
    "programs.start": {
      async run(input, at) {
        const before = found(at, input.program), after = programs.start(before.id)
        if (before.state !== after.state) told("program.joined", after, `${after.name} was let in again.`)
        return after
      },
      async would(input, at) { const program = found(at, input.program); return will([`Lets ${quote(program.name)} in again, with the rights it had.`, ...rightsWords(program.grant)]) },
    },

    "asks.list": { run: async (input, at) => paged(kit.asks.list(at.caller, input.state ?? "open"), input, ask => ask.id) },
    "asks.get": { run: async (input, at) => kit.asks.get(at.caller, input.ask) ?? refuse("not-found", "There is no request with this id or code.") },
    "asks.withdraw": { run: async (input, at) => kit.asks.withdraw(at.caller, input.ask) },
    "asks.settle": {
      proves: true,
      async run(input, at) {
        const caller = at.caller.kind === "person" ? at.caller : refuse("person-only", "A program can never answer this.")
        const ask = await kit.asks.settle({ caller, ask: input.ask, seen: input.seen, yes: input.yes, proof: input.proof, for: input.for })
        return { data: ask, once: SHOWN_ONCE }
      },
    },

    "proofs.list": { run: async (_, at) => { const { person } = whoOf(at.caller); return { items: proofs.of(person.id), factory: kit.store.get("factory") ?? "", person: person.id } } },
    "proofs.add": {
      // A word is never kept in a request. The key of an app and that of a passkey are no secret, so any way that the person has can let them in.
      proves: (input, at) => input.proof !== undefined || input.lost === true || input.kind === "word" || !proofs.has(whoOf(at.caller).person.id) || (input.kind === "app" && proofs.of(whoOf(at.caller).person.id).some(one => one.id === ownId(input.answer) && one.counts === null)),
      async run(input, at) {
        const { person } = whoOf(at.caller), known = input.kind === "app" ? proofs.of(person.id).find(one => one.id === ownId(input.answer) && one.counts === null) : undefined
        if (known) return known
        const lost = input.lost === true && !at.ask && proofs.has(person.id)
        if (lost) {
          // Every program of this account can come this way. So it is slow, everybody hears of it, and whoever still has a way stops it by using it.
          if (!at.door) refuse("only-here", "Only the app or the command on the factory's own computer can do this.")
        } else if (at.ask) {
          // The person has said yes to exactly this with a way that they have.
        } else if (proofs.has(person.id)) {
          if (!input.proof) refuse("wrong", "You have a way already, so this needs its answer as well: your word, or your passkey.", { at: "proof" })
          const not = await proofs.wrong(person.id, proofs.ownDigest(person.id), proofs.read(input.proof!), whoOf(at.caller).signIn)
          if (not) refuse("wrong", not, { at: "proof" })
        } else if (!at.door) {
          // The first one is what everything else rests on. A sign-in that somebody copied long ago must not be enough to set it. Over the private
          // socket comes only what runs in the account of the factory itself, and there the app does this as soon as it is opened.
          const device = await kit.device(at)
          if (!device || at.now - device.added > LIMITS.proofMs) refuse("not-now", "Your first way needs a sign-in that is less than ten minutes old. Sign in anew and do this first.")
        }
        const added = await proofs.add(person.id, { ...input, ...(lost ? { counts: at.now + LIMITS.lostMs } : {}) }), what = `${WAYS[added.kind]} named ${quote(added.name)}`
        kit.events.add({ type: "log", project: null, id: added.id, says: lost ? `Somebody said that all ways of ${person.name} to say yes are lost, and added ${what}. It counts in ${span(LIMITS.lostMs)}. If that was not you, take it away, or say yes to anything with a way that you have.` : `${person.name} added a way to say yes: ${what}${at.from ? `, from ${at.from}` : ""}. If that was not you, take it away and sign that device out.`, only: { people: [person.id], program: null } })
        return added
      },
      async would(input) { return will(`Lets ${input.kind === "app" ? `the app on ${quote(input.name)}` : `${WAYS[input.kind]} named ${quote(input.name)}`} say yes in your name from now on.`) },
    },
    "proofs.remove": {
      proves(input, at) { const all = proofs.of(whoOf(at.caller).person.id), gone = all.find(one => one.id === input.id); return input.proof !== undefined || !gone || gone.counts !== null || all.filter(one => one.counts === null).length === 1 },
      async run(input, at) {
        const { person } = whoOf(at.caller), all = proofs.of(person.id).filter(one => one.counts === null || one.id === input.id), gone = all.find(proof => proof.id === input.id) ?? refuse("not-found", "You have no such way.")
        // One that does not count yet gives nobody anything.
        if (gone.counts === null) {
          if (all.length === 1) refuse("refused", "This is the only way you have. Add another one first.")
          const proof = at.ask ? null : proofs.read(input.proof ?? refuse("wrong", "This needs the answer of a way that stays.", { at: "proof" })), not = proof && await proofs.wrong(person.id, proofs.ownDigest(person.id), proof, whoOf(at.caller).signIn)
          if (not) refuse("wrong", not, { at: "proof" })
          // Whoever gives the answer of the one that goes has perhaps lost all the others.
          if (proof ? (gone.kind === "word" ? proof.kind === "word" : proof.kind === "passkey" && passkeyOf(proof.answer) === gone.id) : proofs.last(person.id) === gone.id) refuse("wrong", "This is the answer of the one that you take away. Use one that stays.", { at: "proof" })
        }
        proofs.remove(person.id, gone.id)
        kit.events.add({ type: "log", project: null, id: gone.id, says: `${person.name} took a way to say yes away: ${quote(gone.name)}.`, only: { people: [person.id], program: null } })
        return { ok: true }
      },
      async would(input, at) { const gone = proofs.of(whoOf(at.caller).person.id).find(one => one.id === input.id) ?? refuse("not-found", "You have no such way."); return will(`Takes ${quote(gone.name)} away. You cannot say yes with it any more.`) },
    },
  }
}
const versionFor = (program: Program): string => sha(JSON.stringify(program.grant)).slice(0, 12)
