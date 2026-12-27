// What the factory remembers. The engine keeps the notes and says who may change which.

import type { Output } from "../../operations"
import type { At, MakeOwns } from "../kit"
import { isRefusal } from "../refuse"
import { quote, whole } from "../words"
import { act, again, byEngine, could, named, read, will } from "./shared"

type Memory = Output<"memory.write">
export const memoryOwns: MakeOwns = kit => {
  const note = async (at: At, id: string): Promise<Memory> => { const port = kit.port(at); return (await port.read("memory.get", { project: port.id, memory: id }, at.signal)).note }
  /** Null when there is no such note, which the engine then says when it is asked to change it. */
  const known = (at: At, id: string): Promise<Memory | null> => note(at, id).catch((error: unknown) => { if (isRefusal(error) && error.code === "not-found") return null; throw error })
  return {
    "memory.find": read(kit, "memory.find"), "memory.get": read(kit, "memory.get"),
    "memory.write": {
      async run(input, at) { const { id } = await act(kit.port(at), "memory.write", input, at); return note(at, id ?? "") },
      async would(input, at) {
        const name = await named(kit.port(at), at.signal)
        return will([`Writes a ${input.kind} into the memory of ${name}, and every agent that works there can read it: ${whole(input.title)}`, `Its text: ${whole(input.body)}`, ...(input.replaces ? [`It takes the place of ${quote((await known(at, input.replaces))?.title ?? input.replaces, 200)}.`] : [])])
      },
      decides: byEngine(kit, "memory.write"),
    },
    "memory.adopt": {
      async run(input, at) { await act(kit.port(at), "memory.adopt", input, at); return note(at, input.memory) },
      async would(input, at) {
        const port = kit.port(at), { title, body } = await note(at, input.memory)
        await could(port, "memory.adopt", input, at)
        return will([`Every agent that works in ${await named(port, at.signal)} is told this from then on: ${whole(title)}`, `Its text: ${whole(body)}`])
      },
      decides: byEngine(kit, "memory.adopt"),
      found: again(kit),
    },
    "memory.dispute": {
      async run(input, at) { await act(kit.port(at), "memory.dispute", input, at); return note(at, input.memory) },
      async would(input, at) {
        const { title } = await note(at, input.memory), says = await could(kit.port(at), "memory.dispute", input, at)
        return will([`Says that the note ${quote(title, 300)} is wrong, and why: ${whole(input.why)}`, /stays in force/.test(says) ? "It stays in force until a person decides." : "It does not count any more until somebody brings it back."])
      },
      decides: byEngine(kit, "memory.dispute"),
      found: again(kit),
    },
    "memory.restore": {
      async run(input, at) { await act(kit.port(at), "memory.restore", input, at); return note(at, input.memory) },
      async would(input, at) {
        const port = kit.port(at), { note: now, earlier } = await port.read("memory.get", { project: port.id, memory: input.memory }, at.signal), says = await could(port, "memory.restore", input, at)
        if (says === "It counts as it is.") return will(`The note ${quote(now.title, 300)} counts as it is, so nothing changes.`)
        const back = earlier.find(older => (input.version === null ? older.status === "current" : older.version === input.version)) ?? now
        return will([`Brings back how the note ${quote(now.title, 300)} was in ${await named(port, at.signal)}. Every other version stays, and a note that took its place goes out of use.`, `Its title: ${whole(back.title)}`, `Its text: ${whole(back.body)}`])
      },
      decides: byEngine(kit, "memory.restore"),
      found: again(kit),
    },
    "memory.retire": {
      async run(input, at) { await act(kit.port(at), "memory.retire", input, at); return note(at, input.memory) },
      async would(input, at) { return will(`Takes the note ${quote((await known(at, input.memory))?.title ?? input.memory, 300)} out of use in ${await named(kit.port(at), at.signal)}. It stays readable.`) },
      decides: byEngine(kit, "memory.retire"),
    },
  }
}
