// What a project may spend and where it asks a person.

import type { Output } from "../../operations"
import type { At, MakeOwns, Port } from "../kit"
import { refuse } from "../refuse"
import { listed, quote, usd } from "../words"
import { act, again, byEngine, could, named, personFor, read, will } from "./shared"

const STEPS = { intake: "takes in reports from outside", plan: "starts work after a plan is made", change: "goes on with a change that was checked", merge: "merges a change", publish: "puts something out", lesson: "takes over a lesson" }
export const partOwns: MakeOwns = kit => {
  /** Each engine counts by itself what a person spends in its project. So without a project this is about all of them. */
  function where(input: { project?: string }, at: At): Port[] {
    const ports = input.project === undefined ? kit.ports(at.caller).filter(port => port.can("limits.give")) : [kit.port(at)]
    return ports.length ? ports : refuse("not-found", "There is no project yet for which a person could have a limit.")
  }
  /** Somebody of this factory, by the name that people know. */
  async function whom(id: string, at: At): Promise<string> {
    const people = await kit.own("people.list", { limit: 200 }, at).catch(() => null)
    if (!people) return id
    return people.items.find(one => one.id === id)?.name ?? refuse("not-found", `Nobody here has the id ${quote(id, 60)}. There are: ${listed(people.items.map(one => one.id))}.`, { at: "person" })
  }
  return {
  "breakers.list": read(kit, "breakers.list"),
  "breakers.reset": {
    async run(input, at) { await act(kit.port(at), "breakers.reset", input, at); return { ok: true } },
    async would(input, at) {
      const port = kit.port(at), says = await could(port, "breakers.reset", input, at)
      return will(/tried again now/.test(says) ? `Has ${quote(input.name, 200)} tried again at once in ${await named(port, at.signal)}. One attempt goes out, and work that waited for it goes on. When that fails as well, it is left alone for longer.` : `${quote(input.name, 200)} is not left alone, or it is being tried at this moment. Nothing changes.`)
    },
    found: again(kit),
  },
   "skills.used": read(kit, "skills.used"),
  "limits.get": {
    async run(input, at) {
      const port = kit.port(at), { lines } = await port.read("limits.get", input, at.signal), caller = at.caller
      const seen = kit.programs.list().filter(program => program.state === "on" && program.grant.limits.usdPerDay !== null && (program.grant.projects === null || program.grant.projects.includes(port.id)) && (caller.kind === "program" ? program.id === caller.program.id : caller.kind === "person" && (caller.person.role === "owner" || program.for.id === caller.person.id)))
      return { lines: [...lines, ...seen.map(program => ({ of: "program a day, in all projects", who: program.name, usd: program.grant.limits.usdPerDay, used: program.usedToday.usd }))] }
    },
  },
  "limits.set": {
    async run(input, at) {
      await act(kit.port(at), "limits.set", input, at)
      const setting: Output<"limits.set"> = { key: "budgets.dayUsd", value: input.dayUsd, about: "The most this project may spend in a day, in dollars.", from: "person", where: null, locked: false, protected: true }
      return setting
    },
    async would(input, at) {
      const port = kit.port(at), { spend } = await port.read("projects.get", { project: port.id }, at.signal), name = await named(port, at.signal)
      // What is spent grows by itself, so it is no part of what a person says yes to: the request would be out of date before anybody read it.
      return will(`Sets the daily limit of ${name} to ${usd(input.dayUsd)}. ${spend.limit === null ? "Now there is none that is known." : `Now it is ${usd(spend.limit)}.`}${input.dayUsd <= spend.today ? " That much is spent today already, so nothing more starts today." : ""}`, spend.limit !== null && input.dayUsd > spend.limit ? `Up to ${usd(input.dayUsd - spend.limit)} more a day.` : null)
    },
    decides: byEngine(kit, "limits.set"),
  },
  "limits.give": {
    async run(input, at) {
      const ports = where(input, at), name = await whom(input.person, at)
      for (const port of ports) await act(port, "limits.give", input, at)
      const setting: Output<"limits.give"> = { key: `budgets.people.${input.person}`, value: input.dayUsd, about: `The most that all goals of ${name} together may cost in a day, in dollars, in each project by itself.`, from: "person", where: null, locked: false, protected: true }
      return setting
    },
    async would(input, at) {
      const ports = where(input, at), name = await whom(input.person, at), names = await Promise.all(ports.map(port => named(port, at.signal)))
      for (const port of ports) await could(port, "limits.give", input, at)
      const place = names.length === 1 ? `in ${names[0]}` : `in each of these projects by itself: ${listed(names)}`
      return will(input.dayUsd === null ? `Takes away the limit that ${quote(name, 80)} has ${place}. Only the daily limit of the project holds them then.` : `All goals of ${quote(name, 80)} together may cost at most ${usd(input.dayUsd)} a day ${place}, also those that programs began for them. When that is used up, work on them stops until midnight. The work of others goes on.`)
    },
    async decides(input, at) {
      for (const port of where(input, at)) { const why = await personFor(port, "limits.give", input, at); if (why !== null) return why }
      return null
    },
    // The same number twice is the same as once, in every project.
    found: async () => null,
  },
  "autonomy.set": {
    async run(input, at) {
      await act(kit.port(at), "autonomy.set", input, at)
      const setting: Output<"autonomy.set"> = { key: `autonomy.${input.step}`, value: input.mode, about: `Whether the factory asks a person before it ${STEPS[input.step]}.`, from: "person", where: null, locked: false, protected: true }
      return setting
    },
    async would(input, at) { const name = await named(kit.port(at), at.signal); return will(input.mode === "auto" ? `The factory ${STEPS[input.step]} in ${name} without asking anybody. What stops it then are its own checks. Changes to promises still ask.` : `From now on the factory asks a person before it ${STEPS[input.step]} in ${name}.`) },
    decides: byEngine(kit, "autonomy.set"),
  },
}
}
