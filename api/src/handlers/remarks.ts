// Remarks on a change. They are kept here, because the engine has no place for them. Whoever works on the change right now hears of one at once.

import type { Id } from "../../contract"
import type { Input, Output } from "../../operations"
import type { At, MakeOwns, Port } from "../kit"
import { refuse } from "../refuse"
import { newId, type ApiStore, type Row } from "../store"
import { cut, line, quote, whole } from "../words"
import { paged, whoOf, will } from "./shared"

type Remark = Output<"comments.add">
const remarkOf = (row: Row): Remark => ({ id: row.id, change: row.change, by: JSON.parse(row.by_whom), at: row.at, file: row.file, line: row.line, body: row.body, replyTo: row.reply, settled: row.settled !== null, told: row.told })

/** What somebody still has to do something about, for the one who makes the change again. Those about no line in particular stand among the words. */
export function openRemarks(store: ApiStore, project: Id, change: Id): { ids: Id[]; words: string[]; notes: { file: string; line: number; text: string }[] } {
  const rows = store.all("SELECT * FROM remark WHERE project = ? AND change = ? AND settled IS NULL ORDER BY n", project, change).map(remarkOf), placed = rows.filter(({ file, line }) => file !== null && line !== null)
  return { ids: rows.map(({ id }) => id), notes: placed.map(({ file, line, body }) => ({ file: file!, line: line!, text: cut(body, 4_000) })), words: rows.filter(row => !placed.includes(row)).map(({ by, file, body }) => `${line(by.name)}${file === null ? "" : `, on ${line(file)}`}: ${body}`) }
}
export const settle = (store: ApiStore, ids: readonly Id[], now: number): void => { for (const id of ids) store.run("UPDATE remark SET settled = ? WHERE id = ? AND settled IS NULL", now, id) }

export const remarkOwns: MakeOwns = kit => {
  const { store } = kit
  const change = (port: Port, id: Id, at: At): Promise<Output<"changes.get">> => port.read("changes.get", { project: port.id, change: id }, at.signal)
  const one = (project: Id, of: Id, id: Id, at: string): Row => store.one("SELECT * FROM remark WHERE id = ? AND project = ? AND change = ?", id, project, of) ?? refuse("not-found", `There is no remark ${quote(id, 40)} on ${of}.`, { at })

  async function fits(port: Port, input: Input<"comments.add">, at: At): Promise<void> {
    const { files } = await change(port, input.change, at)
    if (input.file !== undefined && !files.some(file => file.path === input.file)) refuse("wrong", `The change does not touch ${quote(input.file, 200)}. It touches: ${files.slice(0, 12).map(file => quote(file.path, 120)).join(", ") || "nothing"}.`, { at: "file" })
    if (input.line !== undefined && input.file === undefined) refuse("wrong", "Say in which file this line is.", { at: "file" })
    if (input.replyTo !== undefined) one(port.id, input.change, input.replyTo, "replyTo")
  }
  /** Tells those that work on this change. That one of them ends meanwhile, or that the caller may not speak to agents, takes nothing from the remark. */
  async function tell(input: Input<"comments.add">, by: string, id: Id, at: At): Promise<string | null> {
    const running = await kit.call("attempts.list", { project: input.project, task: input.change, outcome: "running", limit: 5 }, at)
    if (running.got !== "data") return null
    const where = `${input.file ? `, ${quote(input.file, 300)}` : ""}${input.line ? `, line ${input.line}` : ""}`, told: string[] = []
    for (const { id: attempt, agent } of (running.data as Output<"attempts.list">).items) {
      const said = await kit.call("agents.message", { project: input.project, attempt, text: `A remark on the change ${input.change}${where}, by ${by}: ${input.text}`.slice(0, 8_000) }, at, { key: `remark:${id}:${attempt}` })
      if (said.got === "data") told.push(`${line(agent)}, attempt ${attempt}`)
    }
    return told.length ? told.join("; ") : null
  }

  return {
    "comments.list": { async run(input, at) { await change(kit.port(at), input.change, at); return paged(store.all("SELECT * FROM remark WHERE project = ? AND change = ? ORDER BY n", input.project, input.change).map(remarkOf), input, remark => remark.id) } },
    "comments.add": {
      async run(input, at) {
        const port = kit.port(at), { person } = whoOf(at.caller), by = kit.actor(at.caller), id = newId("c")
        await fits(port, input, at)
        const told = await tell(input, line(by.name), id, at)
        store.run("INSERT INTO remark(id, project, change, by_whom, person, at, file, line, body, reply, told) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", id, port.id, input.change, JSON.stringify(by), person.id, at.now, input.file ?? null, input.line ?? null, input.text, input.replyTo ?? null, told)
        kit.events.add({ type: "change.commented", project: port.id, id: input.change, says: `${line(by.name)} wrote a remark on the change ${input.change}: ${quote(input.text, 200)}` })
        return remarkOf(one(port.id, input.change, id, "comment"))
      },
      async would(input, at) { await fits(kit.port(at), input, at); return will(`Writes a remark on the change ${input.change}, and tells whoever works on it now: ${whole(input.text)}`) },
    },
    "comments.settle": {
      async run(input, at) {
        const port = kit.port(at), row = one(port.id, input.change, input.comment, "comment")
        if (row.settled === null) store.run("UPDATE remark SET settled = ? WHERE id = ?", at.now, row.id)
        return remarkOf(one(port.id, input.change, row.id, "comment"))
      },
      async would(input, at) { return will(`Marks this remark on ${input.change} as settled: ${whole(one(kit.port(at).id, input.change, input.comment, "comment").body)}`) },
    },
  }
}
