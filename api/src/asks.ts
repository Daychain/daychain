// What a program wants and only a person can decide. Nothing happens before the yes, and the yes counts for one thing only: exactly the
// sentences, the input and the program that were shown. They are worked out again at the moment of the yes. When they come out different, because
// the world went on, the request is stale and nothing is done.
//
// Of an input with secrets the request keeps all but those. The whole of it is held in memory until the request is closed, so a start of the service
// in between loses it: then a yes does nothing, and whoever asked asks again.

import { LIMITS, type Answer, type Ask, type AskText, type Caller, type Id, type Millis, type PersonProof, type Role, type Trial } from "../contract"
import { operation, type Json, type Name, type Output } from "../operations"
import { asJson, digest, sorted } from "./fit"
import { digestOf, hides, written } from "./hidden"
import { isRefusal, refuse } from "./refuse"
import { always, enough } from "./rights"
import { letters, newId, type ApiStore, type Row } from "./store"
import { span } from "./words"

/** The same thing asked by the same program: name and input. */
export const sameOf = (name: Name, input: unknown): string => digestOf(name, asJson(input))
type Actor = Output<"asks.get">["by"]
/** Programs without a sign-in that wait at the same time, and how long none of them makes place for another. */
const STRANGERS = 5, FRESH_MS = 2 * 60_000

export type Asks = {
  make(o: { caller: Caller; by: Actor; name: Name; input: unknown; if: string | null; project: Id | null; needs: Role; trial: Pick<Trial, "would" | "costs">; proof?: string }): Ask
  /** By its id or its code, as far as this caller may see it. */
  get(caller: Caller, ask: string): Ask | null
  row(ask: string): Row | null
  list(caller: Caller, state: "open" | "all"): Ask[]
  /** What this person may settle. */
  mine(row: Row, caller: Caller): boolean
  settle(o: { caller: Extract<Caller, { kind: "person" }>; ask: string; seen: string; yes: boolean; proof?: PersonProof; for?: number }): Promise<Ask>
  withdraw(caller: Caller, ask: string): Ask
  /** Ends every open request of a program that was shut out. */
  drop(program: Id): void
  allowedAgain(program: Id, name: Name, input: unknown): Id | null
  sweep(): void
}

export function createAsks(o: {
  store: ApiStore; now(): Millis
  /** Names this factory, so that a yes for one is nothing for another. */
  factory: string
  /** What it is called, for the person who reads the request. */
  name(): string
  addresses(): string[]
  actor(caller: Caller): Actor
  /** What this person is in the project that the request is about. */
  role(caller: Caller, project: Id | null): Role
  /** What would happen, worked out anew for whoever asked. Throws when it cannot be done any more. */
  trial(row: Row): Promise<Pick<Trial, "would" | "costs">>
  /** Does it, with the person's yes behind it. */
  perform(row: Row, by: Extract<Caller, { kind: "person" }>): Promise<Answer>
  /** Null when a person is there. Otherwise the sentence that says why it does not count. */
  proven(caller: Extract<Caller, { kind: "person" }>, digest: string, proof: PersonProof | undefined, name: Name): Promise<string | null>
  /** This sign-in has shown it as well: it asked, and the same person said yes to it in another window. */
  shown(signIn: Id, kind: PersonProof["kind"]): void
  told(type: "ask.made" | "ask.settled", ask: Ask, onlyFor: { people: Id[]; program: Id | null } | null): void
}): Asks {
  const { store, now } = o, doing = new Set<Id>()
  /** By request: the whole input of one with secrets. Only here, never on a disk. */
  const held = new Map<Id, string>()
  const find = (ask: string): Row | null => store.one("SELECT * FROM ask WHERE id = ?1 OR code = upper(?1) ORDER BY state = 'open' DESC, made DESC LIMIT 1", ask.trim())
  /** An open one whose time is over is over, also when nobody has swept yet. */
  const state = (row: Row): Ask["state"] => (row.state === "open" && row.ends <= now() ? "ended" : row.state)
  /** A yes and what came of it are two things. Between them the operation runs, and a stop in the middle leaves it open whether it was done. */
  const carried = (row: Row): Ask["carried"] => {
    if (row.state !== "yes") return null
    if (row.result === null) return doing.has(row.id) ? "running" : "unknown"
    const { problem } = (JSON.parse(row.result) ?? {}) as { problem?: { code: string; retry: number | null } }
    // An engine that did not hear it names a time to try again. One that fell silent in the middle does not.
    return !problem ? "done" : problem.code === "engine-silent" && problem.retry === null ? "unknown" : "failed"
  }
  const shown = (row: Row): Ask => ({
    id: row.id, code: row.code, operation: row.operation, input: JSON.parse(row.input), project: row.project, by: JSON.parse(row.by_whom), does: JSON.parse(row.does), costs: row.costs, words: row.words,
    seen: row.digest, made: row.made, ends: row.ends, state: state(row), settledBy: row.settled_by ? JSON.parse(row.settled_by) : null, carried: carried(row), result: row.result ? JSON.parse(row.result) : null,
    ways: state(row) !== "open" ? [] : [`daychain confirm ${row.code}`, ...o.addresses().slice(0, 1).map(address => `${address.replace(/\/$/, "").replace("://127.0.0.1", "://localhost")}/confirm/${row.code}`)],
    always: always(row.operation),
  })
  /** One request alone, for somebody who may settle it: with the text that their yes counts for. */
  const whole = (row: Row, caller: Caller): Ask => ({ ...shown(row), text: state(row) === "open" && mine(row, caller) ? row.text : null })
  /** The text again, with what would happen at this moment. Everything else in it stays as it was asked, also the name that the factory had. */
  const textNow = (row: Row, trial: Pick<Trial, "would" | "costs">): string => sorted({ ...JSON.parse(row.text) as AskText, does: trial.would, costs: trial.costs, always: always(row.operation) } satisfies AskText)
  /** Its own person when the role is enough, otherwise every owner. A person's own request is for that person alone. */
  const mine = (row: Row, caller: Caller): boolean => caller.kind === "person" && (row.own ? caller.person.id === row.person : enough(o.role(caller, row.project), row.needs) && (row.person === "" || row.person === caller.person.id || o.role(caller, row.project) === "owner"))
  const sees = (row: Row, caller: Caller): boolean => mine(row, caller) || (caller.kind === "person" && caller.person.id === row.person) || (caller.kind === "program" && row.program === caller.program.id)
  const need = (ask: string, caller: Caller): Row => { const row = find(ask); return row && sees(row, caller) ? row : refuse("not-found", "There is no request with this id or code.") }
  const tell = (type: "ask.made" | "ask.settled", row: Row): void => o.told(type, shown(row), { people: row.person ? [row.person] : [], program: row.program })
  /** Only one of several that come at the same moment gets it. */
  const close = (id: Id, to: Ask["state"], by: Actor | null): Row | null => {
    const closed = store.run("UPDATE ask SET state = ?, settled_by = ?, settled = ? WHERE id = ? AND state = 'open' AND ends > ?", to, by && JSON.stringify(by), now(), id, now())
    if (closed) held.delete(id)
    return closed ? find(id) : null
  }
  /**
   * Any program of this computer can ask to be let in, so only a few of them wait at a time, and an older one makes place for the next. One that came a
   * moment ago keeps its place, or its person would find nothing. Those behind a passkey in the browser are not counted: a person is there already.
   */
  function room(surface: string): void {
    if (surface === "browser") return
    const strangers = store.all("SELECT * FROM ask WHERE state = 'open' AND ends > ? AND person = '' ORDER BY made", now()).filter(row => (JSON.parse(row.by_whom) as Actor).through !== "browser")
    if (strangers.length < STRANGERS) return
    const oldest = strangers[0]!, waits = oldest.made + FRESH_MS - now()
    if (waits > 0) refuse("slow-down", `${strangers.length} programs asked to be let in just now. Say no to those that you do not know, or wait.`, { retry: Math.ceil(waits / 1_000) })
    const closed = close(oldest.id, "ended", null)
    if (closed) tell("ask.settled", closed)
  }
  const settled = (id: Id): never => { const ask = shown(find(id)!); return refuse("settled", ask.state === "ended" ? "Nobody answered it in time, so it ended." : `It is settled already: ${ask.state}${ask.settledBy ? `, by ${ask.settledBy.name}` : ""}.`, { now: ask }) }

  return {
    make({ caller, by, name, input, if: guard, project, needs, trial, proof }) {
      const it = operation(name), program = caller.kind === "program" ? caller.program.id : null, person = caller.kind === "nobody" ? "" : caller.person.id, own = caller.kind === "person", same = sameOf(name, input)
      return store.write(() => {
        const before = store.one("SELECT * FROM ask WHERE state = 'open' AND ends > ? AND program IS ? AND person = ? AND same = ? AND guard IS ? AND proof IS ?", now(), program, person, same, guard, proof ?? null)
        if (before) {
          if (sorted(JSON.parse(before.does)) === sorted(trial.would) && before.costs === trial.costs) return whole(before, caller)
          close(before.id, "stale", null)
        }
        if (caller.kind === "nobody") room(caller.surface)
        else {
          const open = store.one("SELECT COUNT(*) n FROM ask WHERE state = 'open' AND ends > ? AND program IS ? AND person = ?", now(), program, person)!.n as number
          if (open >= LIMITS.openAsks) refuse("limit", `${open} requests wait for an answer already. Take back what is not needed with asks.withdraw, or wait.`, { retry: 600 })
        }
        // Whoever rings at the door waits there. Nobody has to find the ring of yesterday.
        const id = newId("ask"), made = now(), ends = made + (it.outside || caller.kind === "nobody" ? LIMITS.askOutsideMs : LIMITS.askMs), kept = asJson(written(name, input)), text = JSON.stringify(kept), note = (kept as { note?: unknown }).note
        let code = letters(4)
        while (store.one("SELECT 1 FROM ask WHERE code = ? AND (state = 'open' OR made > ?)", code, now() - 7 * LIMITS.askMs)) code = letters(4)
        const counts = sorted({ v: 2, factory: o.factory, name: o.name(), ask: id, code, operation: name, input: digest(kept), if: guard, program: program ?? "", person, by, does: trial.would, costs: trial.costs, always: always(name), ends } satisfies AskText)
        store.run(`INSERT INTO ask(id, code, operation, input, same, guard, project, by_whom, program, person, own, needs, does, costs, words, digest, made, ends, state, proof, text, sign_in)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'open',?,?,?)`, id, code, name, text, same, guard, project, JSON.stringify(by), program, person, Number(own), needs, JSON.stringify(trial.would), trial.costs, typeof note === "string" && note ? note.slice(0, 1_000) : null,
        digest(counts), made, ends, proof ?? null, counts, caller.kind === "person" ? caller.signIn : null)
        if (hides(same)) held.set(id, JSON.stringify(asJson(input)))
        const row = find(id)!
        // A person who is about to settle it in the same breath needs no news about it.
        if (!own) tell("ask.made", row)
        return whole(row, caller)
      })
    },
    get: (caller, ask) => { const row = find(ask); return row && sees(row, caller) ? whole(row, caller) : null },
    row: find,
    list: (caller, which) => store.all(`SELECT * FROM ask ${which === "open" ? "WHERE state = 'open' AND ends > ?1" : "WHERE ?1 > 0"} ORDER BY made DESC, id`, now()).filter(row => sees(row, caller)).map(shown),
    mine,

    async settle({ caller, ask, seen, yes, proof, for: minutes }) {
      const row = need(ask, caller), name = row.operation as Name, it = operation(name), by = o.actor(caller)
      if (!mine(row, caller)) refuse("role", `This is for ${row.needs === "owner" ? "an owner" : "the person of that program or an owner"} to answer.`)
      if (state(row) !== "open") settled(row.id)
      if (!yes) {
        const closed = close(row.id, "no", by) ?? settled(row.id)
        tell("ask.settled", closed)
        return shown(closed)
      }
      if (seen !== row.digest) refuse("changed", "This is not what you saw. Read it again before you say yes.", { now: shown(row), at: "seen" })
      if (minutes !== undefined && (always(name) || !it.undo || !row.program)) refuse("wrong", `${name} cannot be allowed for a while. ${always(name) ?? "Each time needs its own yes."}`, { at: "for" })
      // Taken now: once it is closed, what was held is gone.
      const input = hides(row.same) ? held.get(row.id) : row.input as string
      if (input === undefined) {
        const closed = close(row.id, "stale", null) ?? settled(row.id)
        tell("ask.settled", closed)
        return refuse("changed", "Nothing was done. What was given in secret is kept only while the factory runs, and it was started again since this was asked. Ask again.", { now: shown(closed) })
      }
      const not = await o.proven(caller, row.digest, proof, name)
      if (not) refuse("wrong", not, { at: "proof" })
      // The window that asked is trusted for a while as well. A terminal or a script is no window: other programs use the same sign-in there.
      if (proof && row.own && row.sign_in && ["app", "browser"].includes(shown(row).by.through)) o.shown(row.sign_in, proof.kind)
      // What would happen now, and not when it was asked.
      const trial = await o.trial({ ...row, input }).catch((error: unknown) => { if (isRefusal(error)) return error; throw error })
      if (isRefusal(trial) || digest(textNow(row, trial)) !== row.digest) {
        const closed = close(row.id, "stale", null) ?? settled(row.id)
        tell("ask.settled", closed)
        return refuse("changed", `Nothing was done, because things have changed since it was asked. ${isRefusal(trial) ? trial.message : `Now it would do this: ${trial.would.join(" ")}`}`, { now: shown(closed) })
      }
      doing.add(row.id)
      let closed: Row
      try { closed = close(row.id, "yes", by) ?? settled(row.id) } catch (error) { doing.delete(row.id); throw error }
      if (minutes !== undefined && row.program) store.run("INSERT INTO allowed VALUES(?, ?, ?, ?) ON CONFLICT(program, same) DO UPDATE SET until = excluded.until, ask = excluded.ask", row.program, row.same, now() + minutes * 60_000, row.id)
      const answer = await o.perform({ ...closed, input }, caller).finally(() => doing.delete(row.id))
      tell("ask.settled", find(row.id)!)
      const after = shown(find(row.id)!)
      // What is shown once is in this answer and in no other.
      return answer.got === "data" ? { ...after, result: answer.data as Json } : after
    },
    withdraw(caller, ask) {
      const row = need(ask, caller), own = caller.kind === "program" ? row.program === caller.program.id : caller.kind === "person" && caller.person.id === row.person
      if (!own) refuse("role", "Only whoever asked can take it back. You can say no with asks.settle.")
      if (state(row) === "withdrawn") return shown(row)
      const closed = close(row.id, "withdrawn", o.actor(caller)) ?? settled(row.id)
      tell("ask.settled", closed)
      return shown(closed)
    },
    drop(program) { for (const row of store.all("SELECT * FROM ask WHERE program = ? AND state = 'open'", program)) { const closed = close(row.id, "withdrawn", null); if (closed) tell("ask.settled", closed) } },
    allowedAgain(program, name, input) {
      const row = store.one("SELECT ask.settled_by FROM allowed JOIN ask ON ask.id = allowed.ask WHERE allowed.program = ? AND allowed.same = ? AND allowed.until > ?", program, sameOf(name, input), now())
      return row?.settled_by ? (JSON.parse(row.settled_by) as Actor).id : null
    },
    sweep() {
      for (const row of store.all("SELECT * FROM ask WHERE state = 'open' AND ends <= ?", now())) if (store.run("UPDATE ask SET state = 'ended' WHERE id = ? AND state = 'open'", row.id)) { held.delete(row.id); tell("ask.settled", find(row.id)!) }
      store.run("DELETE FROM allowed WHERE until <= ?", now())
      store.run("DELETE FROM ask WHERE state <> 'open' AND made < ?", now() - 90 * LIMITS.askMs)
    },
  }
}
/** "one day", "15 minutes": how long a request waits. */
export const waitsFor = (ask: Pick<Ask, "made" | "ends">): string => span(ask.ends - ask.made)
