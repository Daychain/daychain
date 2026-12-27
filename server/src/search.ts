// Looks everywhere at once, for a person who only knows a few words of it. It reads what the projects answer at that moment, so nothing is copied
// and nothing can be out of date. The newest comes first.

import type { Handlers, ProjectPort } from "../../api/contract"
import type { Input, Name, Output } from "../../api/operations"
import { seesProject } from "../../api/src/rights"
import type { MessagesHere } from "./messages"
import { no } from "./no"
import { pageOf } from "./page"
import type { Id } from "./protocol"

type Found = Output<"search.all">["items"][number]
type Row<N extends Name> = Output<N> extends { items: readonly (infer T)[] } ? T : never
/** For each place at most so many rows are read, the newest of them. */
const PAGE = 200, PAGES = 10, AROUND = 120

/** Every word has to be there, in any order and any case, as in the other lists. */
export function finder(find: string): (...texts: string[]) => string | null {
  const words = find.toLowerCase().split(/\s+/).filter(Boolean)
  return (...texts) => {
    if (!words.length || !words.every(word => texts.some(text => text.toLowerCase().includes(word)))) return null
    const text = texts.find(text => text.toLowerCase().includes(words[0]!))!.replace(/\s+/g, " ").trim(), at = Math.max(0, text.toLowerCase().indexOf(words[0]!)), from = Math.max(0, at - AROUND), to = at + AROUND * 3
    return `${from ? "…" : ""}${text.slice(from, to)}${to < text.length ? "…" : ""}`
  }
}

/** `messages`: where the service keeps them. It knows who may read which room. Left out, as in some tests: what the projects tell. */
export function searchHandlers(o: { ports(): ProjectPort[]; messages?: Pick<MessagesHere, "search"> }): Handlers {
  async function rows<N extends Name>(port: ProjectPort, name: N, input: object, signal: AbortSignal): Promise<Row<N>[]> {
    const all: Row<N>[] = []
    for (let after: string | undefined, page = 0; page < PAGES; page++) {
      const { items, next } = await port.read(name, { project: port.id, limit: PAGE, ...(after ? { after } : {}), ...input } as unknown as Input<N>, signal) as unknown as { items: Row<N>[]; next: string | null }
      all.push(...items)
      if (!next) break
      after = next
    }
    return all
  }
  async function inProject(port: ProjectPort, find: string, signal: AbortSignal): Promise<Found[]> {
    const hit = finder(find), project = port.id
    const look = async <N extends Name>(name: N, kind: string, say: (row: Row<N>) => { id: Id; title: string; texts: string[]; at: number }): Promise<Found[]> => {
      if (!port.can(name)) return []
      return (await rows(port, name, {}, signal)).flatMap(row => { const { id, title, texts, at } = say(row), part = hit(title, ...texts); return part === null ? [] : [{ kind, id, project, title: title.slice(0, 300), part: part.slice(0, 600), at }] })
    }
    return (await Promise.all([
      look("goals.list", "goal", row => ({ id: row.id, title: row.title, texts: [row.text], at: row.updated })),
      look("tasks.list", "task", row => ({ id: row.id, title: row.title, texts: [row.reason], at: row.updated })),
      look("questions.list", "question", row => ({ id: row.id, title: row.title, texts: [row.body, ...row.options.map(({ label }) => label), row.answered?.words ?? ""], at: row.answered?.at ?? row.opened })),
      look("decisions.list", "decision", row => ({ id: row.id, title: row.summary, texts: [row.why], at: row.at })),
      look("changes.list", "change", row => ({ id: row.id, title: row.title, texts: row.files.map(({ path }) => path), at: row.updated })),
      ...(o.messages ? [] : [look("messages.list", "message", row => ({ id: row.id, title: `${row.from.name} in ${row.thread}`, texts: [row.body], at: row.at }))]),
    ])).flat()
  }
  return {
    "search.all": {
      async run({ find, project, after, limit, ...only }, at) {
        if (!find.trim()) no("wrong", "Say which words.", { at: "find" })
        const ports = o.ports().filter(port => seesProject(at.caller, port.id) && (project === undefined || port.id === project))
        if (project !== undefined && !ports.length) no("not-found", "There is no project with that id.", { at: "project" })
        // A project that does not answer hides nothing of the others. Asked for by name, it says why there is nothing.
        const onlyMessages = Object.values(only).some(value => value !== undefined), hit = finder(find)
        if (only.room !== undefined && project === undefined) no("wrong", "Say in which project this room is.", { at: "project" })
        const said = ports.flatMap(({ id }): Found[] => (o.messages?.search(at, id, { find, ...only }, PAGE * PAGES) ?? []).map(row => ({ kind: "message", id: row.id, project: id, title: row.title.slice(0, 300), part: (hit(row.body) ?? row.body).slice(0, 600), at: row.at })))
        const found = onlyMessages ? [] : await Promise.all(ports.map(port => inProject(port, find, at.signal).catch((error: unknown) => (project === undefined && !at.signal.aborted ? [] : Promise.reject(error)))))
        return pageOf([...said, ...found.flat()].sort((a, b) => b.at - a.at), { after, limit })
      },
    },
  } satisfies Handlers
}
