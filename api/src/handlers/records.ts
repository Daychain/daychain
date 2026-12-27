// The record, what the work cost, and files that somebody sends for a later call.

import { needs, type Output } from "../../operations"
import type { MakeOwns } from "../kit"
import { refuse } from "../refuse"
import { count, dayOf, upper } from "../words"
import { read, will } from "./shared"

type Entry = Output<"records.list">["items"][number]
/** A cell that begins like a formula is one for the programs that open such files. */
export const cell = (value: unknown): string => {
  const text = value === null || value === undefined ? "" : typeof value === "number" || typeof value === "boolean" ? String(value) : String(value).replace(/^(?=[=+\-@\t\r])/, "'")
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}
const row = (values: readonly unknown[]): string => `${values.map(cell).join(",")}\r\n`
const iso = (at: number | null): string => (at === null ? "" : new Date(at).toISOString())
const HEAD = ["number", "at", "by", "kind", "for", "through", "from", "operation", "target", "detail", "ask", "done"]
const asCsv = (entry: Entry): string => row([entry.id, iso(entry.at), entry.by.name, entry.by.kind, entry.by.for, entry.by.through, entry.from, entry.operation, entry.target, entry.detail, entry.ask, entry.ok])
const between = (input: { from?: number; to?: number }): void => { if (input.from !== undefined && input.to !== undefined && input.from > input.to) refuse("wrong", "The end is before the beginning.", { at: "to" }) }

export const recordOwns: MakeOwns = kit => {
  const { service } = kit.o
  return {
    "records.list": { async run(input) { between(input); return service.records(input) } },
    "records.export": {
      async run(input, at) {
        between(input)
        const form = input.form ?? "jsonl"
        const job = kit.jobs.start("records.export", { who: kit.who(at.caller), by: kit.actor(at.caller), project: null, says: "The record is being written into a file." }, async work => {
          let rows = 0
          const { name, bytes, sha256 } = await kit.made.keep(work.id, { name: `record-${dayOf(at.now)}-${work.id.slice(4)}.${form}`, type: form === "csv" ? "text/csv; charset=utf-8" : "application/x-ndjson" }, async function* () {
            if (form === "csv") yield row(HEAD)
            for (let after: string | undefined; ;) {
              work.signal.throwIfAborted()
              const part = service.records({ ...(input.from === undefined ? {} : { from: input.from }), ...(input.to === undefined ? {} : { to: input.to }), limit: 200, ...(after ? { after } : {}) })
              yield part.items.map(entry => (form === "csv" ? asCsv(entry) : `${JSON.stringify(entry)}\n`)).join("")
              rows += part.items.length
              work.says(`${upper(count(rows, "line"))} so far.`)
              if (!part.next) return
              after = part.next
            }
          }())
          return { says: `${upper(count(rows, "line"))} of the record ${rows === 1 ? "is" : "are"} in the file ${name}. Fetch it with: daychain files:get ${work.id} --out ${name}`, result: { rows, form, file: { name, bytes, sha256 } } }
        })
        return { data: job, job: job.id }
      },
      async would(input, at) { return will(`Writes the record${input.from !== undefined ? ` from ${dayOf(input.from)}` : ""}${input.to !== undefined ? ` until ${dayOf(input.to)}` : input.from !== undefined ? " until now" : " from the beginning until now"} into a file. It has the names of people and everything they did.${at.caller.kind === "program" ? " The program can fetch the file." : ""}`) },
    },
    "records.commands": read(kit, "records.commands"),
    "spending.get": { async run(input, at) { between(input); return kit.port(at).read("spending.get", input, at.signal) } }, "spending.split": {
      async run(input, at) {
        between(input)
        const found = await kit.port(at).read("spending.split", input, at.signal)
        // The engine knows people and programs only by their ids.
        const name = (id: string): string | undefined => (input.by === "person" ? kit.o.people.get(id)?.name : input.by === "program" ? kit.programs.get(id)?.name : undefined)
        return { ...found, parts: found.parts.map(part => { const known = name(part.by); return known ? { ...part, by: `${known} (${part.by})` } : part }) }
      },
    },
    "spending.forecast": read(kit, "spending.forecast"), "outcomes.get": { async run(input, at) { between(input); return kit.port(at).read("outcomes.get", input, at.signal) } },
    "spending.export": {
      async run(input, at) {
        between(input)
        const port = kit.port(at), all = await port.usage?.() ?? refuse("not-built", "The engine of this project keeps no list of every use of a model."), some = all.filter(use => use.at >= (input.from ?? 0) && use.at <= (input.to ?? Infinity))
        const text = row(["at", "attempt", "model", "provider", "billing", "tokens read", "tokens read again", "tokens written", "dollars"]) + some.map(use => row([iso(use.at), use.attempt, use.model, use.provider, use.billing, use.fresh, use.cached, use.output, use.cost ?? ""])).join("")
        const body = new TextEncoder().encode(text), fields = { rows: some.length, form: "csv" as const }
        return { data: fields, file: { got: "file", type: "text/csv; charset=utf-8", bytes: body.length, sha256: new Bun.CryptoHasher("sha256").update(body).digest("hex"), fields, body: new Blob([body]).stream() } }
      },
    },
    "files.send": {
      run: async (input, at) => input.for === "message" ? refuse("not-built", needs["server.extras"].says, { at: "for" }) : kit.files.take({ name: input.name, purpose: input.for, who: kit.who(at.caller), body: at.body ?? refuse("wrong", "The file itself is missing. It is the body of the call."), signal: at.signal }),
    },
  }
}
