// Several calls in one. `readSteps` is a short program that only reads: data in which nothing can run. `runCalls` does several things one after
// the other. Each step goes through the same dispatcher as a call of its own, so it has its own right, and each change its own line on the record.

import { LIMITS, type Answer, type Problem } from "../contract"
import { problem } from "../ends"
import { isName, operation, type Input, type Output } from "../operations"
import { at as valueAt, pick } from "./fit"
import { refuse } from "./refuse"
import { count, few, upper } from "./words"

type Step = Input<"calls.read">["steps"][number]
type Result = Output<"calls.read">["results"][number]
type Call = (name: string, input: unknown, signal: AbortSignal) => Promise<Answer>
type Thing = Record<string, unknown>
const isThing = (value: unknown): value is Thing => typeof value === "object" && value !== null && !Array.isArray(value)
const isRef = (value: unknown): value is { $: string } => isThing(value) && Object.keys(value).length === 1 && typeof value.$ === "string"

/** An answer that is a list: a page, or the answers of a step that was done for each. */
const listOf = (data: unknown): unknown[] | null => (Array.isArray(data) ? data : isThing(data) && Array.isArray(data.items) ? data.items : null)
const withList = (data: unknown, items: unknown[]): unknown => (Array.isArray(data) ? items : { ...(data as Thing), items })
const comparable = (value: unknown): value is string | number => typeof value === "string" || typeof value === "number"
function holds(item: unknown, { field, is, value }: NonNullable<Step["where"]>[number]): boolean {
  const has = valueAt(item, field)
  switch (is) {
    case "=": return has === value || (has === undefined && value === null)
    case "!=": return !(has === value || (has === undefined && value === null))
    case "<": return comparable(has) && typeof has === typeof value && has < (value as typeof has)
    case ">": return comparable(has) && typeof has === typeof value && has > (value as typeof has)
    case "has": return Array.isArray(has) ? has.includes(value as never) : typeof has === "string" && typeof value === "string" && has.toLowerCase().includes(value.toLowerCase())
  }
}
function arrange(data: unknown, { where, sort, first }: Step): unknown {
  let items = listOf(data)
  if (!items || (!where && !sort && first === undefined)) return data
  if (where) items = items.filter(item => where.every(rule => holds(item, rule)))
  if (sort) {
    const turned = sort.startsWith("-"), field = sort.replace(/^-/, "")
    // What has no such field comes last, whichever way round it is.
    items = [...items].sort((a, b) => { const x = valueAt(a, field), y = valueAt(b, field), no = Number(!comparable(x)) - Number(!comparable(y)); return no || (comparable(x) && comparable(y) ? (x < y ? -1 : x > y ? 1 : 0) * (turned ? -1 : 1) : 0) })
  }
  return withList(data, first === undefined ? items : items.slice(0, first))
}
/** The fields of one answer. In a page a name that the page itself does not have is meant for each of its items. */
export function keepOf(data: unknown, keep: string[]): unknown {
  const page = isThing(data) && Array.isArray(data.items) ? data : null
  return pick(data, page ? keep.map(path => (Object.hasOwn(page, path.split(".")[0]!) ? path : `items.*.${path}`)) : keep)
}

export async function readSteps(steps: readonly Step[], o: { call: Call; signal: AbortSignal; ms?: number }): Promise<{ results: Result[]; calls: number }> {
  const names = new Set<string>()
  for (const [i, step] of steps.entries()) {
    const here = `steps[${i}]`, it = isName(step.call) ? operation(step.call) : refuse("wrong", `There is no operation "${step.call}".`, { at: `${here}.call` })
    if (it.effect !== "reads") refuse("wrong", `${step.call} changes something. This only reads: use calls.run for changes.`, { at: `${here}.call` })
    if (it.gives !== "data") refuse("wrong", `${step.call} gives ${it.gives === "file" ? "a file" : "a stream"}, which does not fit in here.`, { at: `${here}.call` })
    if (step.call === "calls.read" || step.call === "events.wait") refuse("wrong", `${step.call} cannot be a step.`, { at: `${here}.call` })
    if (step.as === "each" || names.has(step.as)) refuse("wrong", step.as === "each" ? "\"each\" is the item that a step is done for. Take another name." : `Two steps are called "${step.as}".`, { at: `${here}.as` })
    names.add(step.as)
  }
  const known: Thing = {}, results: Result[] = [], ms = o.ms ?? LIMITS.callsMs, late = AbortSignal.timeout(ms), signal = AbortSignal.any([o.signal, late])
  let calls = 0, room: number = LIMITS.resultChars
  /** Only earlier steps, and only what they really have. */
  const look = (path: string, each: unknown): unknown => (path === "each" ? each : path.startsWith("each.") ? valueAt(each, path.slice(5)) : valueAt(known, path))
  const fill = (value: unknown, each: unknown, step: Step): unknown => {
    if (isRef(value)) { const found = look(value.$, each); return found === undefined ? refuse("wrong", `Step "${step.as}" needs "${value.$}", and there is no such value.`, { at: "input" }) : found }
    return Array.isArray(value) ? value.map(item => fill(item, each, step)) : isThing(value) ? Object.fromEntries(Object.entries(value).map(([name, inside]) => [name, fill(inside, each, step)])) : value
  }
  const failed = (step: Step, why: Problem, data: unknown = null): void => void results.push({ as: step.as, ok: false, data: data as Result["data"], problem: { ...why, now: undefined } as Result["problem"], left: 0 })
  const answerOf = async (step: Step, each: unknown): Promise<{ data: unknown } | { problem: Problem }> => {
    let input: unknown
    try { input = fill(step.input ?? {}, each, step) } catch (error) { return { problem: problem("wrong", (error as Error).message, { at: "input" }) } }
    if (signal.aborted) return { problem: problem("slow-down", `${ms / 1_000} seconds were not enough for all steps. Read less at once.`, { retry: 1 }) }
    calls++
    const answer = await o.call(step.call, input, signal)
    if (answer.got === "problem") return late.aborted ? { problem: problem("slow-down", `${ms / 1_000} seconds were not enough for all steps. Read less at once.`, { retry: 1 }) } : { problem: answer.problem }
    return answer.got === "data" ? { data: answer.data } : { problem: problem("wrong", `${step.call} gave no data.`) }
  }

  for (const step of steps) {
    if (step.when) {
      const value = look(step.when.of, undefined), some = !(value === undefined || value === null || value === false || value === "" || (Array.isArray(value) && !value.length))
      if (some !== (step.when.is === "any")) continue
    }
    let data: unknown, wrong: Problem | null = null
    if (step.each === undefined) {
      const answer = await answerOf(step, undefined)
      if ("problem" in answer) { failed(step, answer.problem); continue }
      data = arrange(answer.data, step)
    } else {
      const over = look(step.each, undefined)
      if (!Array.isArray(over)) { failed(step, problem("wrong", `Step "${step.as}" is done for each of "${step.each}", and that is no list.`, { at: "each" })); continue }
      if (calls + over.length > LIMITS.calls) { failed(step, problem("too-large", `Step "${step.as}" would be ${few(over.length)} calls, and ${LIMITS.calls} are possible in one go. Use where or first in the step before.`, { at: "each" })); continue }
      const answers = new Array<Awaited<ReturnType<typeof answerOf>>>(over.length)
      let next = 0
      await Promise.all(Array.from({ length: Math.min(LIMITS.sideBySide, over.length) }, async () => { for (let i; (i = next++) < over.length;) answers[i] = await answerOf(step, over[i]) }))
      const good = answers.flatMap(answer => ("data" in answer ? [answer.data] : [])), bad = answers.flatMap(answer => ("problem" in answer ? [answer.problem] : []))
      if (bad.length) wrong = { ...bad[0]!, detail: `${upper(count(bad.length, "call"))} of ${few(over.length)} did not work. The first: ${bad[0]!.detail}` }
      // Pages are arranged each for itself, single things among each other.
      data = good.some(one => isThing(one) && Array.isArray(one.items)) ? good.map(one => arrange(one, step)) : arrange(good, step)
    }
    // Later steps get everything, also what `keep` leaves out of the answer.
    known[step.as] = data
    const shown = step.keep ? (step.each === undefined ? keepOf(data, step.keep) : (data as unknown[]).map(one => keepOf(one, step.keep!))) : data
    if (step.hide && !wrong) continue
    if (step.hide) { failed(step, wrong!); continue }
    const { value, left, size } = within(shown, room)
    room -= size
    if (value === undefined) { failed(step, problem("too-large", `The answer of "${step.as}" does not fit any more. Use first, where or keep.`, { at: "keep" })); continue }
    if (wrong) { failed(step, wrong, value); results.at(-1)!.left = left } else results.push({ as: step.as, ok: true, data: value as Result["data"], problem: null, left })
  }
  return { results, calls }
}

/** As many whole items as there is room for. Undefined: not even one. */
function within(data: unknown, room: number): { value: unknown; left: number; size: number } {
  const size = JSON.stringify(data ?? null).length
  if (size <= room) return { value: data ?? null, left: 0, size }
  const items = listOf(data)
  if (!items) return { value: undefined, left: 0, size: 0 }
  let used = JSON.stringify(withList(data, [])).length, n = 0
  for (const item of items) { const next = JSON.stringify(item ?? null).length + 1; if (used + next > room) break; used += next; n++ }
  return n ? { value: withList(data, items.slice(0, n)), left: items.length - n, size: used } : { value: undefined, left: items.length, size: 0 }
}

export async function runCalls(calls: Input<"calls.run">["calls"], o: { stop: boolean; signal: AbortSignal; call(name: string, input: unknown, i: number, guard: string | undefined): Promise<Answer> }): Promise<Output<"calls.run">> {
  // A wrong name in the last one is found before the first one is done.
  for (const [i, { call }] of calls.entries()) {
    const here = `calls[${i}].call`, it = isName(call) ? operation(call) : refuse("wrong", `There is no operation "${call}".`, { at: here })
    if (it.effect !== "changes") refuse("wrong", `${call} only reads. Use calls.read for that.`, { at: here })
    if (call === "calls.run" || it.body === "bytes") refuse("wrong", `${call} cannot be done in here.`, { at: here })
  }
  const results: Output<"calls.run">["results"] = []
  let done = 0
  for (const [i, { call, input, if: guard }] of calls.entries()) {
    // Whoever hung up wants nothing more. What was done stays done.
    if (o.signal.aborted) break
    const answer = await o.call(call, input, i, guard), as = String(i + 1)
    if (answer.got === "data" || answer.got === "job") { done++; results.push({ as, ok: true, data: (answer.got === "data" ? answer.data : answer.job) as Result["data"], problem: null, left: 0 }); continue }
    // A request to a person is not done yet, and what comes after it may rest on it.
    results.push(answer.got === "ask" ? { as, ok: false, data: answer.ask as unknown as Result["data"], problem: null, left: 0 } : { as, ok: false, data: null, problem: (answer.got === "problem" ? answer.problem : problem("wrong", `${call} cannot be done in here.`)) as Result["problem"], left: 0 })
    if (o.stop) break
  }
  return { results, done, undone: calls.length - results.length }
}
