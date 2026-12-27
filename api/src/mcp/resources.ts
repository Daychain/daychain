// What a client can attach to a conversation without a tool: the state, and one address for each thing with an id. The text is the same as
// that of the tools `status` and `show`, so nothing can say something else here.
//
//   daychain://status                    the factory
//   daychain://garden-shop/status        one project
//   daychain://garden-shop/goal/G12      everything that `show` knows. ?factory=home when there are several

import type { Client, StreamItem, Tool } from "../../contract"
import { isThing, type Thing } from "./protocol"
import { visible } from "./render"

export type Place = { factory: string | null; project: string | null; what: string; id: string | null }
const kinds = (tools: Tool[]): string[] => (tools.find(it => it.name === "show")?.calls ?? []).flatMap(it => it.value ?? [])

export function placeFrom(uri: unknown, tools: Tool[]): Place | null {
  if (typeof uri !== "string" || uri.length > 500 || !uri.startsWith("daychain://")) return null
  const [path = "", query = ""] = uri.slice("daychain://".length).split("?"), factory = new URLSearchParams(query).get("factory")
  let parts: string[]
  try { parts = path.replace(/\/$/, "").split("/").map(decodeURIComponent) } catch { return null }
  if (parts.length === 1 && parts[0] === "status") return { factory, project: null, what: "status", id: null }
  if (parts.length === 2 && parts[0] && parts[1] === "status") return { factory, project: parts[0], what: "status", id: null }
  if (parts.length === 3 && parts.every(Boolean) && kinds(tools).includes(parts[1]!)) return { factory, project: parts[0]!, what: parts[1]!, id: parts[2]! }
  return null
}
export const uriOf = (it: Place): string => `daychain://${[it.project, it.what, it.id].filter(Boolean).map(part => encodeURIComponent(part!)).join("/")}${it.factory ? `?factory=${encodeURIComponent(it.factory)}` : ""}`

const TEXT = { mimeType: "text/plain" }
export const templates = (tools: Tool[]): Thing[] => [
  { uriTemplate: "daychain://{project}/status", name: "project", title: "How a project is doing", ...TEXT },
  { uriTemplate: "daychain://{project}/{what}/{id}", name: "thing", title: "One thing with an id", description: `what: ${kinds(tools).filter(it => it !== "proof").join(", ")}`, ...TEXT },
]

/** A title from outside, in a list that has no room for marks. */
const named = (title: unknown): string => `"${visible(String(title ?? "")).replace(/\s+/g, " ").replaceAll('"', "'").slice(0, 100)}"`
/** The state, the projects, the goals that are not finished and the questions that wait. When the factory is silent, only the first. */
export async function listResources(client: Client | null, factory: string | null, signal: AbortSignal): Promise<Thing[]> {
  const list: Thing[] = [{ uri: uriOf({ factory, project: null, what: "status", id: null }), name: "status", title: "How the factory is doing", ...TEXT }]
  const answer = await client?.any("calls.read", { steps: [
    { as: "projects", call: "projects.list", input: { limit: 20 }, keep: ["items.*.id", "items.*.name"] },
    { as: "goals", each: "projects.items", call: "goals.list", input: { project: { $: "each.id" }, state: ["contract", "planned", "running", "validating"], limit: 10 }, keep: ["items.*.id", "items.*.title", "items.*.project"] },
    { as: "questions", call: "questions.list", input: { limit: 20 }, keep: ["items.*.id", "items.*.title", "items.*.project"] },
  ] }, { signal }).catch(() => null)
  if (answer?.got !== "data" || !isThing(answer.data) || !Array.isArray(answer.data.results)) return list
  const items = (as: string): Thing[] => {
    const data = (answer.data as { results: unknown[] }).results.filter(isThing).find(it => it.as === as)?.data
    return (Array.isArray(data) ? data : [data]).flatMap(page => (isThing(page) && Array.isArray(page.items) ? page.items.filter(isThing) : []))
  }
  for (const it of items("projects")) list.push({ uri: uriOf({ factory, project: String(it.id), what: "status", id: null }), name: String(it.id), title: `Project ${named(it.name)}`, ...TEXT })
  for (const [as, what] of [["goals", "goal"], ["questions", "question"]] as const) for (const it of items(as)) if (it.project) list.push({ uri: uriOf({ factory, project: String(it.project), what, id: String(it.id) }), name: String(it.id), title: `${what === "goal" ? "Goal" : "Question"} ${named(it.title)}`, ...TEXT })
  return list
}

/** Several changes at once are one. The client reads the thing again anyway. */
const CALM_MS = 2_000, AGAIN_MS = 30_000
/** Calls `tell` when something at one of these addresses changed, until the signal ends it. A factory that is off is asked again. */
export async function follow(client: Client, places: Place[], tell: (uri: string) => void, signal: AbortSignal): Promise<void> {
  const due = new Map<string, ReturnType<typeof setTimeout>>(), soon = (uri: string): void => { if (!due.has(uri)) due.set(uri, setTimeout(() => { due.delete(uri); if (!signal.aborted) tell(uri) }, CALM_MS)) }
  signal.addEventListener("abort", () => { for (const timer of due.values()) clearTimeout(timer) })
  const one = places.length === 1 && places[0]!.project ? { project: places[0]!.project } : {}
  const see = (item: StreamItem): void => {
    if ("still" in item) return
    if ("gap" in item) { for (const place of places) soon(uriOf(place)); return }
    const event = isThing(item.data) ? item.data : {}, data = isThing(event.data) ? event.data : {}
    if (event.type === "log") return
    for (const place of places) {
      if (place.project && event.project && event.project !== place.project) continue
      // A task belongs to a goal, and a try to a task. What the event carries says so.
      if (place.what === "status" || [event.id, data.id, data.goal, data.task, data.change].some(it => it !== undefined && String(it) === place.id)) soon(uriOf(place))
    }
  }
  while (!signal.aborted) {
    try { for await (const item of client.follow(one, { signal })) see(item) } catch { /* It is off. Later perhaps not. */ }
    if (!signal.aborted) await new Promise<void>(done => { const timer = setTimeout(end, AGAIN_MS); function end(): void { clearTimeout(timer); signal.removeEventListener("abort", end); done() } signal.addEventListener("abort", end) })
  }
}
