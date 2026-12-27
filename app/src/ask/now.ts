// A question as the factory has it at this moment, and whether it still waits.
//
// A factory can fail to find one question and still have it in its list of those that are open. Then it waits: nobody is
// told that something is over because one of two answers does not know it.

import { callsOf, useRead, type Got, type Output } from "../calls"
import type { Factory } from "../factory"
import type { Question } from "./classes"

/** Home, the number beside it and this ask in the same words, so it is one answer. */
export const OPEN = { state: "open", limit: 200 } as const
const LOST = new Set(["not-found", "gone", "settled"])
const same = ({ id, project }: Pick<Question, "id" | "project">) => (other: Question): boolean => other.id === id && other.project === project

export type Now = {
  /** Null as long as nothing newer is known. */
  question: Question | null
  /** Somebody answered it, or it was taken back. */
  gone: boolean
}

export function useNow(of: Question): Now & { got: Got<Output<"questions.get">> } {
  const got = useRead("questions.get", { project: of.project, question: of.id })
  const lost = got.is === "failed" && LOST.has(got.why.code)
  const open = useRead("questions.list", lost ? OPEN : null)
  const listed = open.data?.items.find(same(of)) ?? null
  return { got, question: got.data ?? listed, gone: !!got.data?.answered || (lost && open.is === "there" && !listed) }
}

/** The same once. "unknown": the factory did not say. */
export async function lookNow(factory: Factory, of: Question): Promise<Now | "unknown"> {
  const calls = callsOf(factory)
  const one = await calls.ask("questions.get", { project: of.project, question: of.id })
  if (one.got === "data") return { question: one.data, gone: one.data.answered !== null }
  if (one.got === "silence" || !LOST.has(one.problem.code)) return "unknown"
  const open = await calls.ask("questions.list", OPEN)
  if (open.got !== "data") return "unknown"
  const listed = open.data.items.find(same(of)) ?? null
  return { question: listed, gone: !listed }
}
