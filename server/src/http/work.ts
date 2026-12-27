// Protocol 1: workstreams, their tasks, agents, messages, decisions, and the live stream of all of it.

import { allows } from "../people/roles"
import { PROTOCOL } from "../protocol"
import type { Channel, Id, Overview, Role } from "../protocol"
import type { MessageQuery } from "../store"
import type { SignedIn } from "../auth"
import type { Answers } from "../doors/answers"
import { refuse } from "./answers"
import { text, whole } from "./read"
import { frame, KEEP_ALIVE, missedBy, openStream, STREAM_BUFFER } from "./stream"
import { type Call, GET, type Inside, POST, type Route } from "./types"

const WEEK = 7 * 24 * 60 * 60 * 1000
const CHANNELS: Channel[] = ["all", "reviews", "decisions", "merges", "blockers"]
const ANSWER_MAX = 4000

/** Refuses when somebody may do less than this in the project. Without a project the role in the whole factory counts. */
export function need({ people }: Inside, who: SignedIn, role: Role, project: Id | null = null): void {
  const has = people.roleOf(who, project)
  if (!allows(has, role)) refuse(403, `This needs the ${role} role. Your token has the ${has} role.`)
}

/** The reads that both protocols have in the same form. */
export function reads({ o, store, now }: Inside) {
  const workstream = (id: Id) => store.workstream(id) ?? refuse(404, "There is no workstream with that id.")
  const adapter = (ws: Id) => o.adapters.get(ws) ?? refuse(503, "No engine is connected to this workstream.")
  /** The engine is another program: when it fails to answer, say so instead of failing ourselves. */
  const fromEngine = async <T>(read: Promise<T>): Promise<T> => {
    try {
      return await read
    } catch {
      return refuse(502, "The engine did not answer. Try again in a moment.")
    }
  }
  return {
    workstream,
    adapter,
    tasks: (c: Call) => store.tasks(workstream(c.params.ws!).id),
    task: (c: Call) => store.taskDetail(workstream(c.params.ws!).id, c.params.task!) ?? refuse(404, "There is no task with that id."),
    patch: (c: Call) => {
      const w = workstream(c.params.ws!)
      // Only ids the store knows reach the engine, so a made-up id never becomes a file name there.
      const task = store.task(w.id, c.params.task!) ?? refuse(404, "There is no task with that id.")
      return fromEngine(adapter(w.id).patch(task.id))
    },
    agents: (c: Call) => store.agents(workstream(c.params.ws!).id),
    messages: (c: Call) => {
      const channel = (c.query.get("channel") ?? "all") as Channel
      if (!CHANNELS.includes(channel)) refuse(400, `"channel" must be one of: ${CHANNELS.join(", ")}.`)
      const query: MessageQuery = { channel, limit: Math.max(1, whole(c.query, "limit", 50, 200)) }
      const thread = c.query.get("thread")
      if (thread !== null) query.thread = thread
      const agent = c.query.get("agent")
      if (agent !== null) query.agent = agent
      // "before" is the time of the oldest message the client has. A message id works as well and is exact.
      const before = c.query.get("before")
      if (before !== null && /^\d{1,15}$/.test(before)) query.beforeAt = Number(before)
      else if (before !== null) query.before = before
      return store.messages(workstream(c.params.ws!).id, query)
    },
    decisions: (c: Call) => store.decisions(workstream(c.params.ws!).id, whole(c.query, "since", 0, Number.MAX_SAFE_INTEGER)),
    spend: (c: Call) => fromEngine(adapter(workstream(c.params.ws!).id).spend()),
    recent: (ws: Id) => store.decisions(ws, now() - WEEK),
  }
}

/** The option that was picked and the own words of an answer, or a refusal. */
export function readAnswer(body: Record<string, unknown>, options: { id: string; label: string }[]) {
  const option = body.option === undefined ? null : (options.find(x => x.id === body.option) ?? refuse(400, `"option" must be one of the item's choices.`))
  const said = body.answer === undefined ? "" : text(body, "answer", ANSWER_MAX)
  if (options.length && !option && !said) refuse(400, "Pick one of the choices or write an answer.")
  return { option, said, answer: [option?.label, said].filter(Boolean).join(": ") || null, detail: [option && `choice ${option.id}`, said].filter(Boolean).join(": ") }
}

export function workRoutes(inside: Inside, answers: Pick<Answers, "answer">): Route[] {
  const { store, bus, now } = inside
  const read = reads(inside)

  return [
    GET("/api/events", "viewer", (c, who) =>
      openStream(inside, c, who, () => {
        const resume = c.req.headers.get("last-event-id")
        // What the client missed, when the buffer still has all of it and it is small enough to send at once.
        // Otherwise a hello, which tells the client to load everything again.
        const missed = resume !== null && /^\d{1,15}$/.test(resume) ? missedBy(bus, store, who.person, Number(resume)) : null
        const replay = missed?.map(e => frame(e.id, e.event)).join("") ?? null
        return {
          first: replay !== null && replay.length < STREAM_BUFFER / 4 ? replay || KEEP_ALIVE : frame(bus.last(), { type: "hello", protocol: PROTOCOL, at: now() }),
          hear: e => frame(e.id, e.event),
        }
      }),
    ),

    GET("/api/workstreams", "viewer", () => store.workstreams()),
    GET("/api/workstreams/:ws", "viewer", (c): Overview => {
      const w = read.workstream(c.params.ws!)
      return { workstream: w, agents: store.agents(w.id), attention: store.attention(w.id, true), decided: read.recent(w.id), direction: store.workstreamExtra(w.id).direction }
    }),
    GET("/api/workstreams/:ws/tasks", "viewer", read.tasks),
    GET("/api/workstreams/:ws/tasks/:task", "viewer", read.task),
    GET("/api/workstreams/:ws/tasks/:task/patch", "viewer", read.patch),
    GET("/api/workstreams/:ws/agents", "viewer", read.agents),
    GET("/api/workstreams/:ws/messages", "viewer", read.messages),
    GET("/api/workstreams/:ws/attention", "viewer", c => store.attention(read.workstream(c.params.ws!).id, c.query.get("open") === "1")),
    GET("/api/workstreams/:ws/decisions", "viewer", read.decisions),
    GET("/api/workstreams/:ws/spend", "viewer", read.spend),

    POST("/api/attention/:id/resolve", "viewer", async (c, who) => {
      need(inside, who, "member", store.attentionItem(c.params.id!)?.workstream ?? null)
      const { item, detail } = await answers.answer(who, c.params.id!, c.body, undefined)
      return { reply: item, audit: { action: "attention.resolve", target: item.id, detail } }
    }),
  ]
}
