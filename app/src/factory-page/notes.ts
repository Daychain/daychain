// What somebody said that holds from then on. In the memory it is a decision by a person, with the places where it holds.

import type { Input } from "../../../api/operations"
import { useAll, type Row } from "../connect/use"
import type { Can, Got, Listed } from "../calls"
import { useAround } from "../settings/around"

export type Note = Row<"memory.find">
export const EVERYWHERE = "**"
/** The engine puts a rule in one line of what a colleague is given, and cuts it there. */
export const TITLE_MOST = 100, RULE_MOST = 160
/** So many of all the notes that fit go along with one piece of work. */
export const TOGETHER = 5
/** The words of a rule as somebody wrote them. A long one has its beginning as the title. */
export const ruleOf = ({ title, body }: Pick<Note, "title" | "body">): string => body.trim() || title
/** A note needs a title and a text. A short rule is both: any other text would make two short rules alike, and the engine refuses the second one. */
export function noteOf(words: string): Pick<Input<"memory.write">, "title" | "body"> {
  const said = words.trim()
  if (said.length <= TITLE_MOST && !said.includes("\n")) return { title: said, body: said }
  const line = said.split("\n")[0]!
  return { title: line.length <= TITLE_MOST ? line : `${line.slice(0, TITLE_MOST - 1).replace(/\s+\S*$/, "")}…`, body: said }
}
export const isWide = ({ scope }: Pick<Note, "scope">): boolean => scope.some((place) => /^\*{1,2}(\/\*{1,2})?$/.test(place))
/** Only what a person said and what counts. What agents decided stands with the goal where they did. */
export const isRule = ({ by, status }: Pick<Note, "by" | "status">): boolean => by.kind === "person" && (status === "current" || status === "disputed")

/** What somebody said once and what no longer holds: taken away, or said differently since then. */
const wasRule = ({ by, status }: Pick<Note, "by" | "status">): boolean => by.kind === "person" && (status === "retired" || status === "superseded")

export function useRules(): { can: Can; list: Got<Listed<Note>>; rules: Note[]; before: Note[] } {
  const { project } = useAround()
  const { can, list } = useAll("memory.find", project ? { project: project.id, kind: "decision" } : null, project?.id)
  const all = list.data?.items ?? []
  return { can, list, rules: all.filter(isRule), before: all.filter(wasRule) }
}

/** The engine gives notes by a person to everybody but those who judge: a note could otherwise soften them. */
export const HEARS = "Everybody who plans, tests and makes something. Not those who judge the work, so that nobody can talk them round"
/** Only so much of a rule goes along with a task. Null while it fits. */
export const lengthOf = (words: string): string | undefined => (words.trim().length > RULE_MOST ? `Only the first ${RULE_MOST} letters of a rule go along with each task. This one has ${words.trim().length}. Say it shorter, or make a skill of it.` : undefined)
