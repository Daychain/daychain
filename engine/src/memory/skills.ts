// Skills say how to do something. A brief names a skill and says when it helps;
// the text itself is only read when an agent asks for it, and every time that
// happens is recorded.
//
// They come from the approved copy of the factory. What lies in the project's
// own branch does not count, because an agent can write there. An engine that
// was started without a factory has the ones that ship with it.

import type { Database } from "bun:sqlite"
import failingTestFirst from "../../skills/failing-test-first/SKILL.md" with { type: "text" }
import handingOver from "../../skills/handing-over/SKILL.md" with { type: "text" }
import reportingAFinding from "../../skills/reporting-a-finding/SKILL.md" with { type: "text" }
import type { Crew, Millis, Role, SeatSkill } from "../contract"
import { oneLine } from "../text"
import { parseFrontmatter } from "./frontmatter"

export type Skill = SeatSkill & { /** Roles it was written for. Empty means nobody in particular. */ roles: string[] }
export type SkillLoad = { skill: string; attempt: number; at: Millis }

export interface Skills {
  list(role: Role): Skill[]
  /** The text of a skill this role has, or of one file that comes with it. Records the load. Null when there is no such thing. */
  load(role: Role, name: string, attempt: number): string | null
  /** The files that come with a skill this role has. None when there is no such skill. */
  files(role: Role, name: string): SeatSkill["files"]
  loads(): SkillLoad[]
  /** A brief named what is behind these refs to this attempt. Only the skills among them count. */
  offered(refs: string[], attempt: number): void
  /** The work of these attempts went in. */
  helped(attempts: number[]): void
}
/** What happened to a skill. A factory counts it to find the ones that nobody needs. */
export type SkillUse = (skill: string, attempt: number, what: "offered" | "opened" | "helped") => void

/** Their word decides whether work is good. Only a skill that names them may tell them how to judge. */
const JUDGES: readonly Role[] = ["tester", "reviewer", "signer", "user_tester"]


export function createSkills({ db, crew, now, used = () => {} }: { db: Database; crew: Crew | null; now: () => Millis; used?: SkillUse }): Skills {
  db.run("CREATE TABLE IF NOT EXISTS skill_load (skill TEXT NOT NULL, attempt INTEGER NOT NULL, at INTEGER NOT NULL)")
  const list = (role: Role): Skill[] => (crew ? ofSeat(crew, role) : SHIPPED).filter(skill => (skill.roles.length ? skill.roles.includes(role) : !JUDGES.includes(role)))

  return {
    list,
    load(role, name, attempt) {
      const slash = name.indexOf("/"), skill = list(role).find(item => item.name === (slash < 0 ? name : name.slice(0, slash)))
      if (!skill) return null
      const text = slash >= 0 ? skill.files.find(file => file.path === name.slice(slash + 1))?.text ?? null
        : skill.body + (skill.files.length ? `\n\nFiles that come with this skill:\n${skill.files.map(file => `- skill:${skill.name}/${file.path}`).join("\n")}` : "")
      if (text === null) return null
      db.query("INSERT INTO skill_load (skill, attempt, at) VALUES (?, ?, ?)").run(name, attempt, now())
      used(skill.name, attempt, "opened")
      return text
    },
    files: (role, name) => list(role).find(item => item.name === name)?.files ?? [],
    offered(refs, attempt) { for (const ref of refs) if (ref.startsWith("skill:")) used(ref.slice("skill:".length), attempt, "offered") },
    helped(attempts) {
      const loads = db.query<{ skill: string; attempt: number }, [string]>("SELECT DISTINCT CASE WHEN instr(skill, '/') THEN substr(skill, 1, instr(skill, '/') - 1) ELSE skill END skill, attempt FROM skill_load WHERE attempt IN (SELECT value FROM json_each(?)) ORDER BY attempt, skill").all(JSON.stringify(attempts))
      for (const { skill, attempt } of loads) used(skill, attempt, "helped")
    },
    loads: () => db.query<SkillLoad, []>("SELECT skill, attempt, at FROM skill_load ORDER BY rowid").all(),
  }
}

/**
 * The approved copy says who gets a skill and no longer whom it names. One that everybody was given names nobody. The user tester
 * never gets such a skill, so it does not count here.
 */
function ofSeat({ seats }: Crew, role: Role): Skill[] {
  const others = Object.entries(seats).filter(([name]) => name !== "user_tester").map(([, seat]) => seat)
  return seats[role].skills.map(skill => ({ ...skill, roles: others.every(seat => seat.skills.some(item => item.name === skill.name && item.body === skill.body)) ? [] : [role] }))
}

const SHIPPED: Skill[] = [failingTestFirst, handingOver, reportingAFinding].map(text => {
  const parsed = parseFrontmatter(text)
  if (!parsed.ok) throw new Error(`A skill that ships with the engine cannot be read. ${parsed.problem}`)
  const { name, description, metadata } = parsed.meta as { name: string; description: string; metadata?: { roles?: string } }
  // The format allows only text in metadata, so several roles are separated by commas or spaces.
  return { name, description: oneLine(description, 300), body: parsed.body, files: [], roles: metadata?.roles?.split(/[\s,]+/).filter(Boolean) ?? [] }
})
