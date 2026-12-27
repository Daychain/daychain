// Requests to a service of the product. Each request and its answer is evidence.

import type { Computer } from "../../computer/contract.ts"
import { s } from "../../tools/schema.ts"
import { type Answer, firstLine, type Keep, openServices, type Quote, serviceArgument, type Surface } from "./surface.ts"

const mostBodyBytes = 1024 * 1024
const shownBody = 6000
const requestMs = 30_000
const mostTogether = 5

type Exchange = { at: number; ms: number; service: string; method: string; path: string; status: number | null }
type Aimed = { args: Record<string, unknown>; name: string; port: number; url: URL }
type Sent = { request: { service: string; method: string; path: string; headers: unknown; body: string | null }; response: { status: number; headers: [string, string][]; body: string; note: string } | null; error?: string; ms: number }

export function openHttp(computer: Computer, keep: Keep, quote: Quote): Surface {
  const services = openServices(computer)
  const service = serviceArgument(services)
  const exchanges: Exchange[] = []
  const one = {
    method: s.one(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]),
    path: s.text('Starts with "/", for example "/items?done=true".', 4000),
    headers: s.list(s.object({ name: s.text(undefined, 200), value: s.text(undefined, 8000, 0) }), 40),
    body: s.text("Sent exactly as given. Set a content-type header with it.", 100_000, 0),
    ...service.schema,
  }

  /** Where a request goes. Null when it would leave the product. */
  async function aim(args: Record<string, unknown>): Promise<Aimed | null> {
    const { name, port } = service.pick(args), path = args["path"] as string
    const { url: base } = await computer.open(name)
    const url = URL.parse(path, base)
    return !path.startsWith("/") || url === null || url.origin !== base ? null : { args, name, port, url }
  }

  async function send({ args, name, port, url }: Aimed): Promise<Sent> {
    const method = args["method"] as string
    const path = args["path"] as string
    const headers = new Headers({ host: `localhost:${port}` })
    const body = args["body"] as string | undefined
    const request = { service: name, method, path, headers: args["headers"] ?? [], body: body ?? null }
    const at = Date.now()
    try {
      for (const header of (args["headers"] ?? []) as { name: string; value: string }[]) headers.append(header.name, header.value)
      const response = await fetch(url, { method, headers, redirect: "manual", signal: AbortSignal.timeout(requestMs), ...(body === undefined ? {} : { body }) })
      const { text, note } = await readBody(response)
      const ms = Date.now() - at
      exchanges.push({ at, ms, service: name, method, path, status: response.status })
      return { request, response: { status: response.status, headers: [...response.headers], body: text, note }, ms }
    } catch (error) {
      const ms = Date.now() - at
      exchanges.push({ at, ms, service: name, method, path, status: null })
      return { request, response: null, error: firstLine(error), ms }
    }
  }
  const outside: Answer = { ok: false, text: 'The path must start with "/" and stay inside the product.' }
  const kept = ({ request, response, error, ms }: Sent) => ({ request, response, ...(error === undefined ? {} : { error }), ms })
  const shown = ({ response, error }: Sent): string => (response === null ? `No answer. ${error}` : [`Status ${response.status}`, ...response.headers.map(([key, value]) => `${key}: ${value}`), "", response.body || "(no body)", response.note].join("\n"))

  return {
    broken: () => null,
    troubles: () => [],
    restarted: async () => {},
    unsettled: async () => null,
    async close() {
      await keep("network", "json", `${exchanges.length} requests, in order.`, JSON.stringify(exchanges, null, 2))
    },
    tools: [
      {
        name: "request",
        description: "Sends one HTTP request to the product and shows the answer. Redirects are shown, not followed. Cookies are not kept: send them yourself when needed.",
        acts: true,
        schema: s.object(one, ["method", "path"]),
        async run(args) {
          const aimed = await aim(args)
          if (aimed === null) return outside
          const sent = await send(aimed)
          const { request: { method, path }, response, error, ms } = sent
          await keep("http", "json", `${method} ${path} ${response === null ? "got no answer" : `answered ${response.status}`}`, JSON.stringify(kept(sent), null, 2), response !== null)
          return response === null ? { ok: false, text: `There was no answer to ${method} ${path}. ${error}` } : { ok: true, text: `${method} ${path} was answered after ${ms} ms.\n${quote("answer", shown(sent), shownBody)}` }
        },
      },
      {
        name: "send_together",
        description: "Sends two to five requests at the same moment, as when several people or programs want something at once, and shows every answer. All of them are one proof.",
        acts: true,
        schema: s.object({ requests: s.list(s.object(one, ["method", "path"]), mostTogether, undefined, 2) }),
        async run(args) {
          const aimed = await Promise.all((args["requests"] as Record<string, unknown>[]).map(aim))
          if (!aimed.every((one) => one !== null)) return outside
          const sent = await Promise.all(aimed.map(send))
          const answered = sent.every(({ response }) => response !== null), counts = sent.map(({ response }) => response?.status ?? "none").join(", ")
          await keep("http", "json", `${sent.length} requests at the same moment, answered ${counts}`, JSON.stringify({ together: sent.map(kept) }, null, 2), answered)
          return { ok: answered, text: `${sent.length} requests went out at the same moment.\n${sent.map((one, index) => `Request ${index + 1}, ${one.request.method} ${one.request.path}:\n${quote("answer", shown(one), Math.floor((2 * shownBody) / sent.length))}`).join("\n")}` }
        },
      },
    ],
  }
}

async function readBody(response: Response): Promise<{ text: string; note: string }> {
  const parts: Uint8Array[] = []
  let size = 0
  for await (const part of response.body ?? []) {
    parts.push(part)
    size += part.length
    if (size > mostBodyBytes) break
  }
  const bytes = Buffer.concat(parts).subarray(0, mostBodyBytes)
  const note = size > mostBodyBytes ? `[only the first ${mostBodyBytes / 1024 ** 2} MB was read]` : ""
  // A cut can fall inside a character, which is not a sign of a binary answer.
  const text = bytes.toString("utf8")
  return text.includes("\0") ? { text: "", note: `[binary, ${size} bytes] ${note}`.trim() } : { text, note }
}
