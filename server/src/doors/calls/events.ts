// Protocol 2: the live stream. A hello always comes first and says whether it goes on from where the app was. The light one has only the numbers of the
// summary. When the factory ends a stream on purpose, the last line says why.

import { PROTOCOL, type Live } from "../../../../shell/connect/contract/client-contract"
import type { Envelope } from "../../bus"
import { frame, KEEP_ALIVE, missedBy, openStream, STREAM_BUFFER } from "../../http/stream"
import { GET, type Inside, type Route } from "../../http/types"
import { no } from "../../no"
import type { Notice } from "../../notices"
import type { Shapes } from "../shapes"

/** Several changes within this time give one summary. */
const SUMMARY_MS = 100
/** With `with=notices`. An app that does not know it reads the whole factory again for an unknown event, so it comes only to those who ask. */
type Told = { type: "notice"; notice: Notice }

export function eventCalls(inside: Inside, shape: Shapes): Route[] {
  const { o, bus, people, now } = inside
  const line = (id: number | null, event: Live | Told): string => frame(id, event)

  return [
    GET("/api/events", "viewer", (c, who) => {
      const scope = c.query.get("scope") ?? "full"
      if (scope !== "full" && scope !== "summary") no("wrong", `"scope" must be full or summary.`, { at: "scope" })
      const light = scope === "summary", ends: (() => void)[] = []
      return openStream(inside, c, who, send => {
        /** Read anew each time: the role may have changed since the stream began. */
        const still = () => people.fresh(who)
        let last = "", timer: ReturnType<typeof setTimeout> | null = null
        const summary = (): string => { const text = line(null, { type: "summary", summary: shape.summary(still()) }), fresh = text !== last; last = text; return fresh ? text : "" }
        const soon = () => void (timer ??= setTimeout(() => { timer = null; try { send(summary()) } catch { /* It cannot be read now. The next change says it. */ } }, SUMMARY_MS))
        ends.push(() => timer && clearTimeout(timer))
        const ended = o.troubles?.follow(soon)
        if (ended) ends.push(ended)
        if (c.query.get("with") === "notices" && o.notices) ends.push(o.notices.listen(who.person, who.surface === "desktop" ? "app" : "browser", notice => send(line(null, { type: "notice", notice }))))

        const event = ({ id, event }: Envelope): string => {
          if (event.type === "workstream" || event.type === "attention") soon()
          if (light) return ""
          if (event.type === "workstream") return line(id, { type: "workstream", workstream: shape.workstream(event.workstream) })
          if (event.type === "attention") return line(id, { type: "attention", workstream: event.workstream, items: shape.attentions(event.items, still()) })
          if (event.type === "chat") return line(id, { type: "chat", session: event.session, message: shape.message(event.message) })
          return event.type === "hello" ? "" : line(id, event)
        }
        const resume = c.req.headers.get("last-event-id"), missed = resume !== null && /^\d{1,15}$/.test(resume) ? missedBy(bus, inside.store, who.person, Number(resume)) : null
        const replay = missed && missed.map(event).join(""), resumed = replay !== null && replay.length < STREAM_BUFFER / 4
        const hello = line(resumed && resume !== null ? Number(resume) : bus.last(), { type: "hello", protocol: PROTOCOL, at: now(), run: o.run ?? "", resumed })
        return { first: hello + (resumed ? replay : "") + summary() + KEEP_ALIVE, hear: event, last: why => line(null, { type: "bye", why }) }
      }, () => ends.forEach(end => end()))
    }),
  ]
}
