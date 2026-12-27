// What a session was told when it began: which rules, notes and skills, and in
// which version. It is written down when the brief is made, because a note or a
// rule can be another one an hour later. The text itself is not kept here.

import type { Brief } from "../contract"
import type { Work } from "../context/access"
import type { MemoryStore } from "../memory/store"
import { sha256 } from "../text"
import { versionOf } from "../memory/versions"
import type { Book } from "./record"

/** `whole`: its text was in the brief. Otherwise only its name was, and the agent could open it. */
export type BriefPart = { kind: string; name: string; version: string | null; whole: boolean }
export type Told = { attempt: number; revision: string; bytes: number; parts: BriefPart[] }

export const short = (text: string): string => sha256(text).slice(0, 12)

/** The parts by kind, name and version. What has no version of its own, such as a handover, is one thing for ever and gets none. */
export function partsOf(brief: Brief, o: { role: string; work: Work; memory: Pick<MemoryStore, "read"> | null; skills: readonly { name: string; body: string }[] }): BriefPart[] {
  const { work } = o, notes = (id: string): string | null => { try { const note = o.memory?.read(id); return note ? versionOf(note) : null } catch { return null } }
  const version = (kind: string, name: string): string | null => {
    switch (kind) {
      case "doc": case "file": case "files": case "map": return work.revision.slice(0, 12)
      case "skill": { const skill = o.skills.find(item => item.name === name); return skill ? short(skill.body) : null }
      case "memory": return notes(name)
      case "task": return work.task ? short(JSON.stringify(work.task.spec)) : null
      case "contract": return work.contract ? `v${work.contract.version}` : null
      case "tests": return work.tests ? work.tests.digest.slice(0, 12) : null
      case "change": return work.change ? work.change.digest.slice(0, 12) : null
      default: return null
    }
  }
  const open = (whole: boolean) => (ref: string): BriefPart => { const at = ref.indexOf(":"), kind = at < 0 ? ref : ref.slice(0, at), name = at < 0 ? ref : ref.slice(at + 1); return { kind, name, version: version(kind, name), whole } }
  return [{ kind: "instructions", name: o.role, version: short(brief.system), whole: true }, ...brief.receipt.included.map(open(true)), ...brief.receipt.offered.map(open(false))]
}

/** The same for a whole brief, as it is written down when the session begins. */
export const toldBy = (brief: Brief, o: Parameters<typeof partsOf>[1]): Omit<Told, "attempt"> => ({ revision: o.work.revision, bytes: brief.receipt.bytes, parts: partsOf(brief, o) })

/** Null for a session from before this was kept. */
export function told(book: Book, attempt: number): Told | null {
  const row = book.one("SELECT * FROM brief WHERE attempt = ?", attempt)
  return row && { attempt, revision: row.revision, bytes: row.bytes, parts: JSON.parse(row.parts) }
}
