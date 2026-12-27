// What is lost when the factory goes back to an earlier state, counted in what it has now. Said to an owner before the yes, because "everything since
// Tuesday" does not tell anybody what that was.

import type { Database } from "bun:sqlite"
import { count, listed, quote } from "../../../api/src/words"
import type { Sql } from "../store"

type Count = { one: string; many: string; in: "store" | "service"; sql: string }
const COUNTS: Count[] = [
  { one: "task was finished", many: "tasks were finished", in: "store", sql: "SELECT count(*) n FROM task WHERE status = 'done' AND updated > ?" },
  { one: "question was answered", many: "questions were answered", in: "store", sql: "SELECT count(*) n FROM attention WHERE resolved > ? AND answer IS NOT NULL" },
  { one: "message was written by a person", many: "messages were written by people", in: "service", sql: "SELECT count(*) n FROM talk_message WHERE at > ? AND author LIKE 'person:%'" },
  { one: "person came in", many: "people came in", in: "store", sql: "SELECT count(*) n FROM person WHERE added > ?" },
  { one: "device was signed in", many: "devices were signed in", in: "store", sql: "SELECT count(*) n FROM token WHERE created > ?" },
  { one: "project was made", many: "projects were made", in: "service", sql: "SELECT count(*) n FROM project WHERE made > ?" },
]

/** One sentence, or null when nothing of all that happened. What cannot be counted is left out. */
export function since(at: number, { store, service }: { store: Sql; service: Database }): string | null {
  const found = COUNTS.flatMap(({ one, many, in: where, sql }) => {
    try {
      const { n } = (where === "store" ? store.one<{ n: number }>(sql, at) : (service.query(sql).get(at) as { n: number }))!
      return n ? [n === 1 ? `1 ${one}` : `${n.toLocaleString("en")} ${many}`] : []
    } catch { return [] }
  })
  return found.length ? `${found.length > 1 ? `${found.slice(0, -1).join(", ")} and ${found.at(-1)}` : found[0]}.` : null
}

/** So many projects are named. More would hide the rest of what is said. */
const NAMED = 8
/**
 * What putting a copy back does to the code of each project. The repositories of the factory's own are in its data and go back with it, also what was
 * merged since. One that lies in a folder of a person is not touched. `counted` false: the copy is of another factory, so nothing here can be counted.
 */
export function byProject(at: number, { store, service }: { store: Sql; service: Database }, counted = true): string[] {
  type Row = { id: string; name: string; ours: number }
  let rows: Row[], merged: Map<string, number>
  try {
    rows = service.query("SELECT id, name, ours FROM project WHERE archived IS NULL AND folder IS NOT NULL ORDER BY made").all() as Row[]
    merged = new Map(store.all<{ id: string; n: number }>("SELECT workstream id, count(*) n FROM task WHERE status = 'done' AND commit_id <> '' AND updated > ? GROUP BY workstream", at).map(({ id, n }) => [id, n]))
  } catch { return [] }
  const own = rows.filter(({ ours }) => ours), theirs = rows.filter(({ ours }) => !ours), names = (of: Row[]): string => listed([...of.slice(0, NAMED).map(({ name }) => quote(name, 80)), ...(of.length > NAMED ? [count(of.length - NAMED, "more")] : [])])
  const back = counted ? own.flatMap(row => { const n = merged.get(row.id) ?? 0; return n ? [{ ...row, n }] : [] }) : []
  return [
    ...back.slice(0, NAMED).map(({ name, n }) => `In ${quote(name, 80)} ${n === 1 ? "1 change that was merged since then is" : `${n.toLocaleString("en")} changes that were merged since then are`} set aside too.`),
    ...(back.length > NAMED ? [`In ${count(back.length - NAMED, "more project")} merged changes are set aside too.`] : []),
    ...(theirs.length ? [`In ${names(theirs)} the code stays as it is, because ${theirs.length === 1 ? "it lies in a folder" : "they lie in folders"} outside of the factory.`] : []),
    ...(own.length ? ["What was sent to another place, such as GitHub, stays there."] : []),
  ]
}
