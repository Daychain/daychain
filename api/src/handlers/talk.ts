// Questions for a person, what agents settled, and what was said.

import { needs, type Input, type Name, type Output } from "../../operations"
import type { At, MakeOwns, Own, Owns, Port } from "../kit"
import { actorOf } from "../ports/shape"
import { isRefusal, refuse } from "../refuse"
import { addressed, messageOf } from "../talk"
import { quote, whole } from "../words"
import { act, again, as, could, noteOf, paged, personFor, read, will, whoOf } from "./shared"
import { enough } from "../rights"

type Question = Output<"questions.get">
export const talkOwns: MakeOwns = kit => {
  /** The question as it is now, and only when it is still the one that was seen. */
  async function open(port: Port, input: { question: string; seen?: string }, at: At): Promise<Question> {
    const now = await port.read("questions.get", { project: port.id, question: input.question }, at.signal).catch((error: unknown) => {
      // A project may tell only its open ones. Whether there was one and it is settled stands in the record of what happened.
      const before = isRefusal(error) && error.code === "not-found" ? kit.events.last("question.answered", port.id, input.question) : null
      if (before) refuse("settled", before.says, { now: { answered: before.at } })
      throw error
    })
    if (now.answered) refuse("settled", `${now.answered.by.name} answered it already: ${quote(now.answered.words, 300)}`, { now })
    if (input.seen !== undefined && now.seen !== input.seen) refuse("changed", "The question or its options are not those you saw.", { at: "seen", now })
    return now
  }
  const option = (question: Question, id: string | undefined): Question["options"][number] | null => (id === undefined ? null : question.options.find(each => each.id === id) ?? refuse("wrong", `There is no option ${quote(id, 60)}. There are: ${question.options.map(each => each.id).join(", ") || "none, so answer in words"}.`, { at: "option" }))

  /** Which way to go is for whoever may work here, and they are here. What needed an owner needs a proof that one is there. */
  const forThem = (question: Question, at: At): boolean => at.caller.kind === "person" && question.class === "direction" && question.needs !== "owner"
  /** One that has its answer, as whoever changes it saw it. */
  async function settled(port: Port, input: { question: string; seen: string }, at: At): Promise<Question> {
    const now = await port.read("questions.get", { project: port.id, question: input.question }, at.signal)
    if (!now.answered) refuse("not-now", `Nobody answered ${now.id} yet. Answer it with questions.answer.`, { now })
    if (now.seen !== input.seen) refuse("changed", "The question has another answer than the one you saw.", { at: "seen", now })
    return now
  }

  // ── Messages ──
  // The service keeps them. Until it does, what the agents of a project wrote is read from its engine, and nobody can answer there.
  const list = kit.brought("messages.list"), messages: Owns = {
    "messages.list": {
      async run(input, at) {
        // In the catalogue before it works, so that what is built on it can begin.
        const early = needs["server.rooms"].done ? undefined : (["around", "exchange", "full"] as const).find(field => input[field] !== undefined)
        if (early) refuse("not-built", `${early} of messages.list is not built yet. ${needs["server.rooms"].says}`, { at: early })
        const { project, channel, from } = input
        return list ? list.run({ ...input, ...(channel === undefined ? {} : { channel: await addressed(kit, at, project, channel, "channel") }), ...(from === undefined ? {} : { from: await addressed(kit, at, project, from, "from") }) }, at) : kit.port(at).read("messages.list", input, at.signal)
      },
    },
  }
  /** What the service brought, with names in the place of ids. Before anything else, so that a trial and a request say who is meant. */
  function named<N extends Name>(name: N, names: (input: Input<N>, at: At) => Promise<Input<N>>): void {
    const brought = kit.brought(name)
    if (!brought) return
    const { proves, ...parts } = brought, all = Object.entries(parts) as [string, ((input: Input<N>, at: At, ...rest: unknown[]) => Promise<unknown>) | undefined][]
    Object.assign(messages, { [name]: { ...(proves ? { proves } : {}), ...Object.fromEntries(all.flatMap(([part, does]) => (does ? [[part, async (input: Input<N>, at: At, ...rest: unknown[]) => does(await names(input, at), at, ...rest)]] : []))) } satisfies Partial<Own<N>> })
  }
  if (list) {
    const one = kit.brought("messages.get")
    messages["messages.get"] = { run: (input, at) => (one && input.message.startsWith("m_") ? one.run(input, at) : messageOf(kit, at, input.project, input.message)) }
  }
  named("messages.post", async (input, at) => ({ ...input, to: await addressed(kit, at, input.project, input.to, "to"), ...(input.also ? { also: await Promise.all(input.also.map(one => addressed(kit, at, input.project, one, "to"))) } : {}) }))
  for (const name of ["messages.again", "messages.forward"] as const) named(name, async (input, at) => (input.to === undefined ? input : { ...input, to: await addressed(kit, at, input.project, input.to, "to") }))
  for (const name of ["channels.join", "channels.leave", "channels.change", "channels.archive", "channels.mute", "messages.read"] as const) named(name, async (input, at) => ({ ...input, channel: await addressed(kit, at, input.project, input.channel, "channel"), ...("who" in input && input.who !== undefined ? { who: await addressed(kit, at, input.project, input.who, "to") } : {}) }))

  return {
    "questions.list": {
      async run(input, at) {
        // One project gives its list in parts by itself, however long it is.
        if (input.project !== undefined && !input.mine) return kit.port(at).read("questions.list", input, at.signal)
        const caller = whoOf(at.caller), ports = input.project === undefined ? kit.ports(at.caller).filter(port => port.can("questions.list")) : [kit.port(at)]
        // A port that cannot say what was asked stays silent among several, and says so when it is asked alone.
        const all = await Promise.all(ports.map(async port => { const items: Question[] = []; for (let after: string | undefined; ;) { const some = await port.read("questions.list", { project: port.id, limit: 200, ...(input.state ? { state: input.state } : {}), ...(input.goal ? { goal: input.goal } : {}), ...(after ? { after } : {}) }, at.signal).catch((error: unknown) => { if (ports.length > 1 && isRefusal(error)) return { items: [], next: null }; throw error }); items.push(...some.items); if (!some.next) return items; after = some.next } }))
        return paged(all.flat().filter(question => !input.mine || enough(kit.role(caller, question.project), question.needs)).sort((a, b) => Number(a.answered !== null) - Number(b.answered !== null) || a.opened - b.opened), input, question => `${question.project}/${question.id}`)
      },
    },
    "questions.get": read(kit, "questions.get"),
    "questions.answer": {
      async run(input, at) {
        const port = kit.port(at), before = await open(port, input, at), chosen = option(before, input.option)
        if (!chosen && !input.text) refuse("wrong", before.options.length ? `Choose one of: ${before.options.map(each => each.id).join(", ")}. Or answer in words with \`text\`.` : "The answer is empty.", { at: "option" })
        await act(port, "questions.answer", input, at)
        const by = kit.actor(at.caller)
        return { ...before, answered: { by, option: chosen?.id ?? null, words: [chosen?.label, input.text].filter(Boolean).join(": "), at: at.now, state: port.kind === "engine" ? "received" : "saved" } }
      },
      async would(input, at) {
        const question = await open(kit.port(at), input, at), chosen = option(question, input.option)
        if (!chosen && !input.text) refuse("wrong", question.options.length ? `Choose one of: ${question.options.map(each => each.id).join(", ")}. Or answer in words with \`text\`.` : "The answer is empty.", { at: "option" })
        return { ...will([`Answers this question: ${whole(question.title)}`, ...(chosen ? [`With: ${whole(chosen.label)}. What follows: ${whole(chosen.leadsTo)}`] : []), ...(input.text ? [`In words: ${whole(input.text)}`] : [])]), stands: ["question", ...(chosen ? ["option"] : [])] }
      },
      async decides(input, at) {
        const port = kit.port(at), question = await open(port, input, at)
        // Which way to go is for whoever may work here, and they are here.
        return forThem(question, at) ? null : personFor(port, "questions.answer", input, at)
      },
      async needs(input, at) { return (await open(kit.port(at), input, at)).needs },
      async found(input, at, since) {
        const port = kit.port(at), answered = kit.events.last("question.answered", port.id, input.question), me = actorOf(as(at.caller))
        if (!answered || answered.at < since - 1_000) return null
        const now = await port.read("questions.get", { project: port.id, question: input.question }, at.signal).catch(() => null)
        return now?.answered?.by.id === me.id ? now : null
      },
    },
    "questions.correct": {
      async run(input, at) {
        const port = kit.port(at), before = await settled(port, input, at)
        if (!option(before, input.option) && !input.text) refuse("wrong", "The answer is empty.", { at: "option" })
        await act(port, "questions.correct", input, at)
        return port.read("questions.get", { project: port.id, question: input.question }, at.signal)
      },
      async would(input, at) {
        const port = kit.port(at), question = await settled(port, input, at), chosen = option(question, input.option)
        if (!chosen && !input.text) refuse("wrong", "The answer is empty.", { at: "option" })
        await could(port, "questions.correct", input, at)
        return { ...will([`Changes the answer to this question: ${whole(question.title)}`, `Now it is: ${whole(question.answered!.words)}`, ...(chosen ? [`It becomes: ${whole(chosen.label)}. What follows: ${whole(chosen.leadsTo)}`] : []), ...(input.text ? [`In words: ${whole(input.text)}`] : []), "Whoever works on it at that moment is told."]), stands: ["question", ...(chosen ? ["option"] : [])] }
      },
      async decides(input, at) { const port = kit.port(at); return forThem(await settled(port, input, at), at) ? null : personFor(port, "questions.correct", input, at) },
      async needs(input, at) { return (await settled(kit.port(at), input, at)).needs },
      found: again(kit),
    },
    "questions.withdraw": {
      async run(input, at) { const port = kit.port(at); await act(port, "questions.withdraw", input, at); return port.read("questions.get", { project: port.id, question: input.question }, at.signal) },
      async would(input, at) {
        const port = kit.port(at), question = await open(port, input, at), says = await could(port, "questions.withdraw", input, at)
        return { ...will([`Takes this question back, so that nobody answers it: ${whole(question.title)}${noteOf(input)}`, /stays as it is/.test(says) ? "Everything stays as it is." : question.class === "direction" ? "Whoever asked chooses by themselves, and says what." : "Whoever asked takes a way that does not need the answer."]), stands: ["question"] }
      },
      async decides(input, at) { const port = kit.port(at); return forThem(await open(port, input, at), at) ? null : personFor(port, "questions.withdraw", input, at) },
      found: again(kit),
    },
    "decisions.list": read(kit, "decisions.list"),
    ...messages,
  }
}
