// Connectors that are a few functions of ours over a plain web interface. They
// look like any other connector: their texts are fixed at the approval, too.

import { atMost, type Send } from "../send"
import { Trouble, troubleOf } from "../trouble"
import type { Bounds, Caller } from "../client"
import { npm } from "./npm"
import { osv } from "./osv"

/** `path` is put after the address of the service. The answer is its JSON, or null for "there is no such thing". */
export type Fetch = (path: string, body?: unknown, accept?: string) => Promise<any>
export type OwnTool = { name: string; description: string; inputSchema: Record<string, unknown>; run(args: any, fetch: Fetch): Promise<string> }

export const own: Readonly<Record<string, readonly OwnTool[]>> = { osv, npm }

/** What stands as its version. */
export const OWN = "Daychain's own"
export function openOwn(tools: readonly OwnTool[], at: { url: string; headers: Record<string, string>; send: Send }, bounds: Bounds): Caller {
  const { hostname: host } = new URL(at.url), base = at.url.endsWith("/") ? at.url : `${at.url}/`
  return {
    version: OWN, speaks: null, usable: () => true, close: async () => {},
    list: async () => tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema, annotations: { readOnlyHint: true } })),
    async call({ name }, args, stop) {
      const tool = tools.find(one => one.name === name)
      if (!tool) throw new Trouble("said_no", `There is no ${name}.`, "no")
      const late = AbortSignal.timeout(bounds.seconds * 1000), signal = stop ? AbortSignal.any([stop, late]) : late
      try {
        const text = await tool.run(args, async (path, body, accept = "application/json") => {
          const headers = { ...at.headers, accept, "user-agent": "daychain" }
          const { href } = new URL(`.${path}`, base), request = body === undefined ? new Request(href, { headers, redirect: "manual", signal }) : new Request(href, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(body), redirect: "manual", signal })
          const response = atMost(await at.send(request), bounds.bytes, () => new Trouble("too_large", `${host} sent too much.`))
          if (response.status === 404) { void response.body?.cancel(); return null }
          if (response.status === 429) throw new Trouble("busy", `${host} got too many calls. Try again later.`, "no_effect")
          if (!response.ok) throw new Trouble(response.status >= 500 ? "no_answer" : "said_no", `${host} did not take this (${response.status}).`)
          return response.json()
        })
        return { content: [{ type: "text", text }], structured: undefined, isError: false }
      } catch (error) {
        if (late.aborted) throw new Trouble("too_slow", `${host} did not answer within ${bounds.seconds} seconds.`)
        if (stop?.aborted) throw new Trouble("stopped", "This was stopped before an answer came.")
        throw troubleOf(error, host)
      }
    },
  }
}
