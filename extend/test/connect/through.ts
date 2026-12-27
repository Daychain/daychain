// For a program that runs in a container without a network, before it starts:
//
//   THROUGH=<socket> bun --preload ./test/connect/through.ts bin/try.ts --tour public,key
//
// What it sends over HTTPS goes through the socket of the other half (live.ts door),
// which looks the name up again, checks the address and lets nothing else out. The
// container gets the addresses of the names with --add-host, so that the rest of
// Daychain's code looks names up and checks them as it always does.

import { connect, createServer } from "node:net"

const socket = process.env["THROUGH"]
if (!socket) throw new Error("THROUGH has to name the socket of the other half.")
const bridge = createServer({ allowHalfOpen: true }, client => { const out = connect({ path: socket, allowHalfOpen: true }); client.on("error", () => out.destroy()); out.on("error", () => client.destroy()); client.pipe(out).pipe(client) })
await new Promise<void>(done => bridge.listen(0, "127.0.0.1", done))
bridge.unref()
const proxy = `http://127.0.0.1:${(bridge.address() as { port: number }).port}`, direct = globalThis.fetch
globalThis.fetch = Object.assign(((input: string | URL | Request, init: BunFetchRequestInit = {}) => {
  const to = new URL(input instanceof Request ? input.url : input)
  if (to.protocol !== "https:") return direct(input, init)
  // Our code sends to the address that it checked, with the name beside it. The other half wants the name.
  const headers = new Headers(init.headers ?? (input instanceof Request ? input.headers : {})), name = headers.get("host"), { tls: _, ...rest } = init
  if (name) { headers.delete("host"); to.hostname = name.replace(/:\d+$/, "") }
  return direct(to, { ...rest, headers, proxy })
}) as typeof fetch, { preconnect: direct.preconnect })
