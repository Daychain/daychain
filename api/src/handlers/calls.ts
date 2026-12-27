// What a program needs besides the work itself: several calls in one, waiting, following, long work, and finding out what can be called.

import { optionName, PREFIX, type Problem } from "../../contract"
import { alone, commandName, errorsOf, isBuilt, needs, operation, operationNames, today, waitsFor, type Name } from "../../operations"
import type { At, Kit, MakeOwns } from "../kit"
import { isOf } from "../webhooks"
import { type Filter } from "../events"
import { versionOf } from "../fit"
import { ONCE } from "../dispatch"
import { findOperations } from "../find"
import { keyOf } from "../keys"
import { openapi } from "../openapi"
import { sinceWords } from "../pictures"
import { refuse } from "../refuse"
import { readSteps, runCalls } from "../run"
import { waitFor } from "../wait"
import { paged, whoOf } from "./shared"

const CLEAR = 3
/** What a step shows one time is not kept under the key of all the steps either. A yes can show any of them. */
const onceOf = (call: string): string[] => (call === "asks.settle" ? Object.values(ONCE).flat() : ONCE[call as Name] ?? [])
export const callOwns: MakeOwns = kit => {
  /** Only what this caller may hear of, with the rights of the moment in which it happens. */
  const filter = (at: At, { project, types }: { project?: string; types?: string[] }): Filter => seen => {
    const now = at.still()
    return now !== null && kit.hears(now, seen) && (project === undefined || seen.event.project === project) && isOf(types ?? [], seen.event.type)
  }
  const mayStop = (kit: Kit, at: At, who: string): boolean => who === kit.who(at.caller) || (at.caller.kind === "person" && (at.caller.person.role === "owner" || kit.programs.of(at.caller.person.id).some(program => who === `program:${program.id}`)))
  const seesJob = (at: At, { job, who }: { job: { project: string | null }; who: string }): boolean => (job.project === null || kit.sees(at.caller, job.project)) && mayStop(kit, at, who)
  const jobOf = (at: At, id: string) => { const found = kit.jobs.get(id); return found && seesJob(at, found) ? found.job : refuse("not-found", "There is no such job.") }
  const long = (name: Name): string | null => { const { person } = operation(name); return person ? `${person.when ? `Only then: ${person.when} ` : ""}${person.why}${person.ask === false ? " A program cannot ask for it." : ""}` : null }

  return {
    "calls.get": {
      async run(input, at) {
        const { known, done, status, answer } = keyOf(kit.store, kit.who(at.caller), input.key)
        const now = answer?.got === "job" ? kit.jobs.get(answer.id)?.job ?? null : answer?.got === "ask" ? kit.asks.get(at.caller, answer.id) : answer?.got === "problem" ? answer.problem : answer?.got === "data" ? answer.data : null
        return { known, done, status, answer: now as never }
      },
    },
    "calls.read": {
      async run(input, at) {
        const mark = kit.events.mark(), { results, calls } = await readSteps(input.steps, { signal: at.signal, call: (name, given, signal) => kit.call(name, given, { ...at, signal }) })
        return { results, calls, mark }
      },
    },
    "calls.run": {
      async run(input, at) {
        const data = await runCalls(input.calls, { stop: input.stop ?? true, signal: at.signal, call: (name, given, i, guard) => kit.call(name, given, at, { if: guard, ...(at.key ? { key: `${at.key}:${i + 1}` } : {}) }) })
        return { data, once: input.calls.flatMap(step => onceOf(step.call)) }
      },
      // Each for itself, as things are now. What the first one changes, the second one does not know yet.
      async would(input, at) {
        const would: string[] = [], problems: Problem[] = []
        for (const [i, { call, input: given, if: guard }] of input.calls.entries()) {
          const answer = await kit.call(call, given, at, { if: guard, try: true })
          if (answer.got === "problem") { problems.push(answer.problem); would.push(`${i + 1}. ${call} would be refused: ${answer.problem.detail}`); continue }
          if (answer.got !== "try") continue
          if (answer.trial.problem) problems.push(answer.trial.problem)
          would.push(...(answer.trial.possible ? answer.trial.would.map(says => `${i + 1}. ${says}`) : [`${i + 1}. ${call} would be refused: ${answer.trial.problem?.detail ?? "it is not possible now"}`]), ...(answer.trial.asks ? [`${i + 1}. A person is asked first.`] : []))
        }
        return { would, possible: problems.length === 0, costs: null, files: [] }
      },
    },

    "events.stream": {
      async run(input, at) {
        const stream = kit.events.stream(input.after ?? null, filter(at, input), { signal: at.signal, live: () => at.still() !== null })
        return { data: null as never, stream }
      },
    },
    "events.since": {
      async run(input, at) {
        const found = kit.events.since(input.mark, filter(at, input), input.limit ?? 100) ?? refuse("gone", "What came after that mark is not kept any more. Read factory.status and go on from its mark.", { at: "mark" })
        return { words: sinceWords(found.items, { more: found.more, spent: null }), ...found }
      },
    },
    "events.wait": { run: (input, at) => waitFor(kit, input, at) },

    "jobs.list": { run: async (input, at) => paged(kit.jobs.list().filter(found => seesJob(at, found) && (!input.state || found.job.state === input.state)).map(({ job }) => job), input, job => job.id) },
    "jobs.get": { run: async (input, at) => jobOf(at, input.job) },
    "jobs.stop": { run: async (input, at) => { jobOf(at, input.job); return kit.jobs.stop(input.job) } },

    "files.get": {
      async run({ of }, at) {
        const ask = /^job_/.test(of) ? null : kit.asks.get(at.caller, of), later = (ask?.result as { job?: { id?: string } } | null)?.job?.id
        if (ask && ask.project !== null && !kit.sees(at.caller, ask.project)) refuse("not-found", "There is no such request.")
        // What a request began may have written the file.
        const id = later ? jobOf(at, later).id : ask ? ask.id : jobOf(at, of).id, file = kit.made.get(id) ?? refuse("not-found", "It made no file, or the file is older than 30 days.", { at: "of" }), fields = { name: file.name }
        return { data: fields, file: { got: "file", type: file.type, bytes: file.bytes, sha256: file.sha256, fields, body: file.body() } }
      },
    },

    "operations.find": {
      async run(input, at) {
        const caller = whoOf(at.caller), all = operationNames.map(name => ({ name, now: kit.may(caller, name, null) })), now = new Map(all.map(it => [it.name, it.now]))
        const works = (name: Name): boolean => !["not-built", "not-here"].includes(now.get(name)!), among = input.all ? operationNames : operationNames.filter(works), found = findOperations(input.find ?? null, { among, area: input.area, effect: input.effect }).slice(0, input.limit ?? 8)
        const areas = new Map<string, number>()
        for (const name of among) { const area = name.split(".")[0]!; areas.set(area, (areas.get(area) ?? 0) + 1) }
        return {
          items: found.map(({ name }, i) => { const it = operation(name); return { name, does: it.does, effect: it.effect, now: now.get(name)!, ...(i < CLEAR && input.find ? { input: alone(it.in) as never, example: it.example } : {}) } }),
          areas: [...areas].map(([area, count]) => ({ area, count })),
        }
      },
    },
    "operations.get": {
      async run(input) {
        const name = operationNames.find(name => name === input.name) ?? refuse("not-found", `There is no operation ${input.name}. operations.find looks for them by words.`), it = operation(name)
        const { http } = it, args = [...it.command.args.map(field => ` <${optionName(field)}>`), ...(it.command.also ? [` [${optionName(it.command.also)}]`] : [])].join("")
        return {
          name, does: it.does, more: it.more ?? "", input: alone(it.in) as never, output: alone(it.out) as never, example: today(it.example), role: it.role, effect: it.effect, outside: it.outside ?? null, final: it.final ?? null, undo: it.undo ?? null, person: long(name),
          http: http && `${http.method} ${PREFIX}${http.path}`, command: it.except.command ? null : `daychain ${commandName(name)}${args}`, errors: errorsOf(name), waitsFor: waitsFor(it).map(id => needs[id].says),
        }
      },
    },
    "operations.export": {
      async run(input) {
        const form = input.form ?? "openapi", names = operationNames.filter(name => isBuilt(operation(name)) && operation(name).at === "service")
        const text = JSON.stringify(form === "openapi" ? openapi({ names, server: kit.o.addresses[0] ?? null, version: kit.o.version }) : { version: kit.o.version, operations: Object.fromEntries(names.map(name => { const it = operation(name); return [name, { ...it, in: alone(it.in), out: alone(it.out) }] })) })
        const body = new TextEncoder().encode(text)
        return { data: { form }, version: versionOf(text), file: { got: "file", type: "application/json", bytes: body.length, sha256: new Bun.CryptoHasher("sha256").update(body).digest("hex"), fields: { form }, body: new Blob([body]).stream() } }
      },
    },
  }
}
