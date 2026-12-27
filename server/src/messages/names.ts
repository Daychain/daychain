// Who has which name. A colleague is a seat, "coder-1", and that never changes. The name is given out here, once in the whole factory: in the order of the
// seats, from the file of the worker first and from one shared list after it. Whatever shows an agent asks here, and the engine is told the same names.

import type { Role } from "../../../engine/src/contract"
import { SHARED_NAMES } from "../team"
import type { Id, Millis } from "../protocol"
import { QUIN_NAME } from "./says"
import type { Tables } from "./store"
import { QUIN } from "./types"

// Letters of other alphabets that look like Latin ones. "Mаra" with a Cyrillic letter is the same name for whoever reads it.
const LOOKS: Record<string, string> = Object.fromEntries([..."аaвbеeкkмmнhоoрpсcтtуyхxіiјjѕsԁdɡgαaβbεeηnιiκkνvοoρpτtυuχxɑa"].reduce<[string, string][]>((all, sign, i, signs) => (i % 2 ? all : [...all, [sign, signs[i + 1]!]]), []))
/** How names are compared: without capitals, accents, signs and look-alike letters. */
export const plainOf = (name: string): string => [...name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()].map(sign => LOOKS[sign] ?? sign).join("").replace(/[^\p{L}\p{N}]/gu, "")
/** Words for the owner, the engine and the factory, and the name of whoever leads the team. Nobody else can have them. */
export const RESERVED_NAMES = ["owner", "the owner", "engine", "the engine", "factory", "the factory", "daychain", "orchestrator", "service", "system", "server", "the server", "nobody", "somebody", "unknown", "everyone", "checks", "agent", QUIN_NAME]
const RESERVED = new Set(RESERVED_NAMES.map(plainOf))
export const isReservedName = (name: string): boolean => RESERVED.has(plainOf(name))

const LEAD = /^(?:quin|orchestrator|foreman)(?:-\d+)?$/
export const isQuin = (seat: Id): boolean => LEAD.test(seat)
const partsOf = (seat: Id): { role: string; n: number } | null => { const found = /^(.+)-([1-9]\d*)$/.exec(seat); return found ? { role: found[1]!, n: Number(found[2]) } : null }
const roleName = (seat: Id): string => { const it = partsOf(seat), word = (it?.role ?? seat).replaceAll(/[-_]/g, " "); return `${word.slice(0, 1).toUpperCase()}${word.slice(1)}${it && it.n > 1 ? ` ${it.n}` : ""}` }

export type NameDeps = {
  now(): Millis
  /** Everybody who is here now. */
  people(): { id: Id; name: string }[]
  /** Names of the workers of this project, in the order of the seats, as an owner approved them. Null: no factory files. */
  given(project: Id): Partial<Record<Role, string[]>> | null
  /** "roles": everybody is called by the work, and nothing is given out. */
  rule(project: Id): "people" | "roles"
}
export type Names = ReturnType<typeof openNames>
export function openNames(t: Tables, o: NameDeps) {
  const kept = new Map<string, string>()
  let seen = ""
  const holds = (plain: string): string | null => t.one<{ holder: string }>("SELECT holder FROM talk_name WHERE plain = ? AND until IS NULL", plain)?.holder ?? null
  const isFree = (name: string): boolean => !isReservedName(name) && holds(plainOf(name)) === null
  const give = (plain: string, name: string, holder: string, project: Id | null): void => void t.run("INSERT INTO talk_name(plain, name, holder, project, since) VALUES(?,?,?,?,?)", plain, name, holder, project, o.now())
  const end = (holder: string): void => { t.run("UPDATE talk_name SET until = ? WHERE holder = ? AND until IS NULL", o.now(), holder); kept.delete(holder) }
  const spoke = (holder: string): boolean => { const at = holder.indexOf("/"); return at > 0 && t.one("SELECT 1 FROM talk_message WHERE project = ? AND author = ? LIMIT 1", holder.slice(0, at), `agent:${holder.slice(at + 1)}`) !== null }

  /** People keep their names, whatever is called like them. An agent who never said anything gives way. After that both keep it, with a word behind it. */
  function people(): void {
    const here = o.people(), mark = JSON.stringify(here.map(({ id, name }) => [id, name]))
    if (mark === seen) return
    t.write(() => {
      const rows = t.all<{ holder: string; name: string }>("SELECT holder, name FROM talk_name WHERE until IS NULL AND project IS NULL")
      for (const { holder, name } of rows) if (!here.some(one => one.id === holder && one.name === name)) end(holder)
      for (const { id, name } of here) {
        if (t.one("SELECT 1 FROM talk_name WHERE holder = ? AND until IS NULL", id)) continue
        const plain = plainOf(name) || id, by = holds(plain)
        if (by?.includes("/") && !spoke(by)) end(by)
        give(holds(plain) === null ? plain : `${plain} ${id}`, name, id, null)
      }
    })
    seen = mark
  }

  function next(role: string, n: number, files: readonly string[]): string {
    const own = SHARED_NAMES[SAME[role] ?? role] ?? [], shared = [...own, ...Object.values(SHARED_NAMES).flat()]
    const found = [files[n - 1], ...files, ...shared].find(name => name !== undefined && isFree(name))
    if (found) return found
    // More seats than names. A letter comes behind them: Ada B.
    for (const letter of "BCDEFGHIJKLMNOPQRSTUVWXYZ") for (const name of shared) if (isFree(`${name} ${letter}`)) return `${name} ${letter}`
    return `${roleName(`${role}-${n}`)} ${n}`
  }
  /** "Mara". The same one for as long as nobody changes the file of the worker. */
  function nameOf(project: Id, seat: Id): string {
    if (isQuin(seat)) return QUIN_NAME
    const it = partsOf(seat)
    if (!it || o.rule(project) === "roles") return roleName(seat)
    people()
    const holder = `${project}/${seat}`, files = o.given(project)?.[it.role as Role] ?? [], known = kept.get(holder), want = files[it.n - 1]
    // Somebody wrote another name into the file. What was said before keeps the name of then.
    if (known && !(want && !files.includes(known) && isFree(want))) return known
    return t.write(() => {
      for (let n = 1; n <= it.n; n++) {
        const holder = `${project}/${it.role}-${n}`, now = t.one<{ name: string }>("SELECT name FROM talk_name WHERE holder = ? AND until IS NULL", holder)?.name ?? null, want = files[n - 1]
        if (now !== null && !(want && !files.includes(now) && isFree(want))) { kept.set(holder, now); continue }
        if (now !== null) end(holder)
        const name = next(it.role, n, files)
        give(plainOf(name), name, holder, project)
        kept.set(holder, name)
      }
      return kept.get(holder)!
    })
  }
  /** Every seat of a project that has a name, for its engine: at least the first two of each role, so that a session never begins without one. */
  function all(project: Id, seats: readonly Id[] = []): Record<Id, string> {
    const roles = Object.keys(o.given(project) ?? {}).filter(role => !isQuin(role)), wanted = [...roles.flatMap(role => [`${role}-1`, `${role}-2`]), ...t.all<{ holder: string }>("SELECT holder FROM talk_name WHERE project = ? AND until IS NULL", project).map(({ holder }) => holder.slice(project.length + 1)), ...seats]
    return Object.fromEntries([...new Set(wanted)].filter(seat => !isQuin(seat)).map(seat => [seat, nameOf(project, seat)]))
  }
  /** Somebody can write "@Mara" in the first second of a project. */
  const begin = (project: Id): void => { if (t.one("SELECT 1 FROM talk_name WHERE project = ? AND until IS NULL LIMIT 1", project) === null) all(project) }
  return {
    nameOf, people, isFree, all,
    /** Everybody of this project who has a name, as they are called now. */
    known: (project: Id): { id: Id; name: string; agent: true }[] => (begin(project), t.all<{ holder: string; name: string }>("SELECT holder, name FROM talk_name WHERE project = ? AND until IS NULL", project).map(({ holder, name }) => ({ id: holder.slice(project.length + 1), name, agent: true }))),
    /** Who is meant by a name or a seat in this project. Null: nobody, or more than one. */
    seatCalled(project: Id, called: string): Id | null {
      if (isQuin(called) || plainOf(called) === plainOf(QUIN_NAME)) return QUIN
      begin(project)
      const plain = plainOf(called), rows = t.all<{ holder: string }>("SELECT holder FROM talk_name WHERE project = ? AND until IS NULL AND (plain = ? OR holder = ?)", project, plain, `${project}/${called}`)
      return rows.length === 1 ? rows[0]!.holder.slice(project.length + 1) : null
    },
    /** A project is gone, and its names are free again. */
    forget(project: Id): void { t.run("DELETE FROM talk_name WHERE project = ?", project); for (const holder of [...kept.keys()]) if (holder.startsWith(`${project}/`)) kept.delete(holder) },
  }
}
/** The roles of an engine, by the list of names that fits them. Those of the pack are the same. */
const SAME: Record<string, string> = { coder: "worker", tester: "architect", signer: "designer", user_tester: "designer", rescuer: "lead", planner: "director" }
