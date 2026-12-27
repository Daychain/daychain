// Outside agents and other programs: who they are, their sign-ins, and what they have used up. Of a sign-in only the SHA-256 is kept.
//
// The money. The engine does not know programs, so what one of them spends is worked out here: goals that it began and tasks that it had tried
// again are looked up, and what they cost since midnight counts. An open goal can still use up its whole budget, so that counts as spent when the
// program wants to begin the next one. Otherwise ten goals started in one minute would all stay under a limit that they break together.

import { ACCESS_MS, PROGRAM_TOKEN, type Grant, type Id, type Millis, type Program, type ProgramSignIns, type ShortSignIn, type Who } from "../contract"
import { isName, operation } from "../operations"
import { Refused, refuse } from "./refuse"
import { SETS } from "../contract"
import { letters, secretOf, sha, type ApiStore, type Row } from "./store"
import { dayOf, few, span, usd } from "./words"

const YEAR = 366 * 24 * 3_600_000, OLD_KEY_MS = 10 * 60_000, RENEW_MS = 90 * 24 * 3_600_000, LOOK_MS = 3_000
const KINDS: Record<Program["kind"], string> = { "claude-code": "Claude Code", codex: "Codex", claude: "Claude", agent: "An agent", script: "A script", action: "A workflow", service: "A service" }
const RENEW_TOKEN = /^dcr_[A-Za-z0-9_-]{43}$/
const ROLES = ["viewer", "member", "owner"]

export type Cost = { id: Id; usd: number; open: boolean; goal: Id | null }
export type Programs = ProgramSignIns & {
  make(o: { kind: Program["kind"]; name?: string; person: Who; grant: Grant; trusts?: Program["trusts"] }): Program
  /** What is wrong with these rights for this person, or null. */
  /** `name`: one that somebody chose for it. Nobody has the name of the factory, or one that only looks like that of somebody else. */
  fault(grant: Grant, person: Who, name?: string): { at: string; says: string } | null
  /** A new sign-in of its own. The ones before go on for `older` more. */
  key(id: Id, older?: Millis): string
  byToken(token: string): { id: Id; signIn: Id } | null
  get(id: Id): Program | null
  list(): Program[]
  of(person: Id): Program[]
  change(id: Id, grant: Grant): Program
  stop(id: Id, forGood: boolean): Program
  start(id: Id): Program
  /** Counts one call. The seconds to wait when it is one too many in this minute. */
  count(id: Id, says: string | null): number | null
  /** Looks up what everything it began has cost by now. */
  look(id: Id): Promise<void>
  /** Throws "limit" when this is more than the program may. Otherwise it is set aside until `free` is called. */
  book(id: Id, want: { goals: number; usd: number | null }): { free(): void }
  /** The budget for a goal that names none: what the program may give to one goal, and not more than is left today. Null: the project's usual one. */
  budget(id: Id): number | null
  began(id: Id, what: { project: Id; kind: "goal" | "task"; id: Id; budget: number | null; cost: number }): void
  /** Whether this program began it. */
  mine(id: Id, project: Id, kind: "goal" | "task", what: Id): boolean
  /** Tells at once when its rights change or end, for what stays open meanwhile. */
  hear(id: Id, changed: () => void): () => void
}

export function createPrograms(o: { store: ApiStore; now(): Millis; person(id: Id): Who | null; costs(project: Id): Promise<{ goals: Cost[]; tasks: Cost[] }>; nameFault?(name: string): string | null }): Programs {
  const { store, now } = o
  const minute = new Map<Id, Millis[]>(), aside = new Map<Id, { goals: number; usd: number }>(), looked = new Map<Id, Millis>(), looking = new Map<Id, Promise<void>>()
  const row = (id: Id): Row => store.one("SELECT * FROM program WHERE id = ?", id) ?? refuse("not-found", "There is no such program.")
  const usedOn = (id: Id): { calls: number; goals: number } => (store.one("SELECT calls, goals FROM used WHERE program = ? AND day = ?", id, dayOf(now())) as { calls: number; goals: number } | null) ?? { calls: 0, goals: 0 }
  const spentToday = (id: Id): number => store.one("SELECT COALESCE(SUM(MAX(0, total - day_base)), 0) usd FROM begun WHERE program = ? AND day = ?", id, dayOf(now()))!.usd
  /** What its open goals can still use up. */
  const promised = (id: Id): number => store.one("SELECT COALESCE(SUM(MAX(0, budget - total)), 0) usd FROM begun WHERE program = ? AND open = 1 AND kind = 'goal' AND budget IS NOT NULL", id)!.usd
  const untilMidnight = (): number => { const d = new Date(now()); return Math.max(1, Math.ceil((new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime() - now()) / 1_000)) }

  const shown = (r: Row): Program => {
    const person = o.person(r.person), grant = JSON.parse(r.rights) as Grant, used = usedOn(r.id)
    return {
      id: r.id, name: r.name, for: { id: r.person, name: person?.name ?? r.person, role: person?.role ?? "viewer", added: (person as { added?: Millis } | null)?.added ?? r.made, removed: null },
      kind: r.kind, says: r.says, trusts: r.trusts ? JSON.parse(r.trusts) : null, grant, made: r.made, used: r.used, usedToday: { usd: Math.round(spentToday(r.id) * 100) / 100, ...used },
      state: r.state === "ended" || grant.ends <= now() || !person ? "ended" : r.state,
    }
  }

  const ears = new Map<Id, Set<() => void>>(), tell = (id: Id): void => { for (const changed of [...(ears.get(id) ?? [])]) changed() }
  const signs = {
    add(program: Id, kind: "key" | "access" | "renew", ends: Millis, more: { client?: string; resource?: string; family?: string } = {}): string {
      const token = secretOf(kind === "renew" ? "dcr_" : "dcp_")
      store.run("INSERT INTO sign(hash, program, kind, client, resource, family, made, ends) VALUES(?,?,?,?,?,?,?,?)", sha(token), program, kind, more.client ?? "", more.resource ?? "", more.family ?? "", now(), ends)
      return token
    },
    pair(program: Id, more: { client: string; resource: string; family: string }, renew: boolean): ShortSignIn {
      const { ends: most } = (JSON.parse(row(program).rights) as Grant), ends = Math.min(now() + ACCESS_MS, most)
      return { access: signs.add(program, "access", ends, more), renew: renew ? signs.add(program, "renew", Math.min(now() + RENEW_MS, most), more) : null, ends }
    },
  }

  const programs: Programs = {
    make({ kind, name, person, grant, trusts }) {
      const shownAs = name ?? `${KINDS[kind]} for ${person.name}`, base = `${name ?? kind}${name ? "" : `-${person.name}`}`.normalize("NFKD").replace(/\p{M}+/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32) || "program"
      return store.write(() => {
        let id = base
        for (let n = 2; store.one("SELECT 1 FROM program WHERE id = ?", id); n++) id = `${base}-${n}`
        store.run("INSERT INTO program(id, name, person, kind, trusts, rights, made, state) VALUES(?,?,?,?,?,?,?,'on')", id, shownAs, person.id, kind, trusts ? JSON.stringify(trusts) : null, JSON.stringify(grant), now())
        return shown(row(id))
      })
    },
    fault(grant, person, name) {
      const named = name === undefined ? null : o.nameFault?.(name) ?? null
      if (named) return { at: "name", says: named }
      if (ROLES.indexOf(grant.role) > ROLES.indexOf(person.role)) return { at: "grant.role", says: `A program can do no more than its person, and ${person.name} is ${person.role === "owner" ? "an" : "a"} ${person.role}.` }
      if (grant.ends <= now()) return { at: "grant.ends", says: "That moment is over already." }
      if (grant.ends > now() + YEAR) return { at: "grant.ends", says: "A program gets a sign-in for a year at most." }
      for (const [i, name] of grant.may.entries()) {
        if (Object.hasOwn(SETS, name)) continue
        if (!isName(name)) return { at: `grant.may[${i}]`, says: `There is no operation and no set named "${name}". The sets are ${Object.keys(SETS).join(", ")}.` }
        if (operation(name).person?.ask === false) return { at: `grant.may[${i}]`, says: `${name} can be given to no program. ${operation(name).person!.why}` }
      }
      return null
    },
    key(id, older = 0) {
      return store.write(() => {
        const { ends } = JSON.parse(row(id).rights) as Grant
        store.run("UPDATE sign SET ends = MIN(ends, ?) WHERE program = ? AND kind = 'key'", now() + older, id)
        return signs.add(id, "key", ends)
      })
    },
    byToken(token) {
      if (!PROGRAM_TOKEN.test(token)) return null
      const hash = sha(token), found = store.one("SELECT program FROM sign WHERE hash = ? AND ends > ? AND kind IN ('key', 'access')", hash, now())
      return found && { id: found.program, signIn: `sg_${hash.slice(0, 12)}` }
    },
    get: id => { const found = store.one("SELECT * FROM program WHERE id = ?", id); return found && shown(found) },
    list: () => store.all("SELECT * FROM program ORDER BY made, id").map(shown),
    of: person => store.all("SELECT * FROM program WHERE person = ? ORDER BY made, id", person).map(shown),
    change(id, grant) {
      row(id)
      store.run("UPDATE program SET rights = ? WHERE id = ?", JSON.stringify(grant), id)
      // A sign-in never outlives the rights. A later end needs a new one for browser clients, whose sign-ins are short anyway.
      store.run("UPDATE sign SET ends = ? WHERE program = ? AND kind = 'key' AND ends > ?", grant.ends, id, now() + OLD_KEY_MS)
      store.run("UPDATE sign SET ends = MIN(ends, ?) WHERE program = ?", grant.ends, id)
      tell(id)
      return shown(row(id))
    },
    stop(id, forGood) {
      if (row(id).state !== "ended") store.run("UPDATE program SET state = ? WHERE id = ?", forGood ? "ended" : "off", id)
      if (forGood) store.run("DELETE FROM sign WHERE program = ?", id)
      store.run("DELETE FROM allowed WHERE program = ?", id)
      tell(id)
      return shown(row(id))
    },
    start(id) {
      const found = shown(row(id))
      if (found.state === "ended") return refuse("not-now", "It was ended for good, or its time is over. Let it in anew with programs.create.")
      store.run("UPDATE program SET state = 'on' WHERE id = ?", id)
      return shown(row(id))
    },

    count(id, says) {
      const at = now(), recent = (minute.get(id) ?? []).filter(then => at - then < 60_000), { grant } = shown(row(id))
      if (recent.length >= grant.limits.callsPerMinute) { minute.set(id, recent); return Math.max(1, Math.ceil((recent[0]! + 60_000 - at) / 1_000)) }
      recent.push(at)
      minute.set(id, recent)
      store.run("INSERT INTO used(program, day, calls) VALUES(?, ?, 1) ON CONFLICT(program, day) DO UPDATE SET calls = calls + 1", id, dayOf(at))
      store.run("UPDATE program SET used = ?1, says = COALESCE(?2, says) WHERE id = ?3 AND (COALESCE(used, 0) < ?1 - 1000 OR says IS NOT COALESCE(?2, says))", at, says, id)
      return null
    },
    async look(id) {
      if (now() - (looked.get(id) ?? -LOOK_MS) < LOOK_MS) return
      // Several calls at the same time look once.
      const going = looking.get(id)
      if (going) return going
      const work = (async () => {
        const rows = store.all("SELECT * FROM begun WHERE program = ? AND (open = 1 OR day = ?)", id, dayOf(now())), day = dayOf(now())
        for (const project of new Set(rows.map(item => item.project as Id))) {
          const costs = await o.costs(project).catch(() => null)
          if (!costs) continue
          store.write(() => {
            for (const item of rows.filter(row => row.project === project)) {
              const found = (item.kind === "goal" ? costs.goals : costs.tasks).find(cost => cost.id === item.id)
              if (!found) continue
              // What came in between the last look of a day and midnight counts to the new day. That is too much rather than too little.
              store.run("UPDATE begun SET total = ?1, open = ?2, day_base = CASE WHEN day = ?3 THEN day_base ELSE total END, day = ?3 WHERE project = ?4 AND kind = ?5 AND id = ?6 AND program = ?7", Math.max(found.usd, item.total), Number(found.open), day, project, item.kind, item.id, id)
            }
          })
        }
        looked.set(id, now())
      })().finally(() => looking.delete(id))
      looking.set(id, work)
      return work
    },
    book(id, want) {
      const { grant: { limits }, name } = shown(row(id)), held = aside.get(id) ?? { goals: 0, usd: 0 }, spent = spentToday(id), open = promised(id) + held.usd
      const over = (says: string, retry?: number): never => { throw new Refused("limit", says, { retry }) }
      if (want.usd !== null && limits.usdPerGoal !== null && want.usd > limits.usdPerGoal) over(`"${name}" may give ${usd(limits.usdPerGoal)} to one goal, and this is ${usd(want.usd)}.`)
      if (want.goals && limits.goalsPerDay !== null && usedOn(id).goals + held.goals + want.goals > limits.goalsPerDay) over(`"${name}" may start ${few(limits.goalsPerDay)} goals a day, and has. It goes on in ${span(untilMidnight() * 1_000)}.`, untilMidnight())
      if (limits.usdPerDay !== null) {
        if (spent >= limits.usdPerDay) over(`"${name}" may spend ${usd(limits.usdPerDay)} a day, and what it began has cost ${usd(spent)} today. It goes on in ${span(untilMidnight() * 1_000)}.`, untilMidnight())
        if (want.usd !== null && spent + open + want.usd > limits.usdPerDay + 1e-9) over(`"${name}" may spend ${usd(limits.usdPerDay)} a day. Today it has used ${usd(spent)}, its open goals may still use ${usd(open)}, and this one asks for ${usd(want.usd)}.`, untilMidnight())
      }
      const mine = { goals: want.goals, usd: want.usd ?? 0 }
      aside.set(id, { goals: held.goals + mine.goals, usd: held.usd + mine.usd })
      let freed = false
      return { free() { if (freed) return; freed = true; const all = aside.get(id)!; aside.set(id, { goals: all.goals - mine.goals, usd: Math.max(0, all.usd - mine.usd) }) } }
    },
    budget(id) {
      const { grant: { limits } } = shown(row(id)), left = limits.usdPerDay === null ? null : limits.usdPerDay - spentToday(id) - promised(id) - (aside.get(id)?.usd ?? 0)
      if (left === null) return limits.usdPerGoal
      return Math.max(0.01, Math.floor(Math.min(left, limits.usdPerGoal ?? left) * 100) / 100)
    },
    began(id, what) {
      const day = dayOf(now())
      store.write(() => {
        if (what.kind === "goal") store.run("INSERT INTO used(program, day, goals) VALUES(?, ?, 1) ON CONFLICT(program, day) DO UPDATE SET goals = goals + 1", id, day)
        store.run("INSERT INTO begun VALUES(?,?,?,?,?,?,?,?,?,?,1) ON CONFLICT(project, kind, id, program) DO UPDATE SET open = 1", what.project, what.kind, what.id, id, now(), what.budget, what.cost, what.cost, day, what.cost)
      })
      looked.delete(id)
    },
    mine: (id, project, kind, what) => store.one("SELECT 1 FROM begun WHERE project = ? AND kind = ? AND id = ? AND program = ?", project, kind, what, id) !== null,

    hear(id, changed) { const all = ears.get(id) ?? new Set(); ears.set(id, all.add(changed)); return () => { all.delete(changed); if (!all.size) ears.delete(id) } },

    // ── Short sign-ins, for programs that come in through a browser or a workflow ──
    give: (program, { client, resource, renew }) => store.write(() => signs.pair(program, { client, resource, family: letters(12) }, renew)),
    renew(token, client) {
      if (!RENEW_TOKEN.test(token)) return null
      return store.write(() => {
        const found = store.one("SELECT * FROM sign WHERE hash = ? AND kind = 'renew'", sha(token))
        if (!found || found.client !== client || found.ends <= now()) return null
        // Whoever comes with a used one, or the one before him, has a copy. Nobody can say which, so both are signed out.
        if (found.spent !== null) { store.run("DELETE FROM sign WHERE program = ? AND client = ? AND kind IN ('access', 'renew')", found.program, client); return null }
        const program = programs.get(found.program)
        if (program?.state !== "on") return null
        store.run("UPDATE sign SET spent = ? WHERE hash = ?", now(), found.hash)
        store.run("DELETE FROM sign WHERE family = ? AND kind = 'access'", found.family)
        return signs.pair(found.program, { client, resource: found.resource, family: found.family }, true)
      })
    },
    end(token) {
      const found = store.one("SELECT * FROM sign WHERE hash = ?", sha(token))
      if (found) store.run("DELETE FROM sign WHERE hash = ?1 OR (family = ?2 AND family <> '')", found.hash, found.family)
    },
    trusted({ repository, workflow, branch }) {
      return programs.list().find(({ state, trusts }) => state === "on" && trusts !== null && trusts.repository.toLowerCase() === repository.toLowerCase() && trusts.workflow === workflow && (trusts.branch === null || trusts.branch === branch)) ?? null
    },
  }
  return programs
}
