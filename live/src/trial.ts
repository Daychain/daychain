// A running trial, in the form in which the user tester of the engine already uses
// a product: a computer with a service to open. So the tester works on the very
// image that may go live, and nothing of the engine has to change for it.

import { createServer, type IncomingMessage, request } from "node:http"
import type { AddressInfo, Socket } from "node:net"
import type { Computer, Recipe } from "../../engine/src/computer/contract"
import { Stop } from "./words"

/** `url` is the address of the trial at the front, for example http://acme.shop.try-14.localhost:8080/. */
export function trialComputer(o: { url: string; recipe: Recipe; front: string; logs?(service: string): Promise<string> }): Computer {
  const at = new URL(o.url), open = new Set<Socket>(), ends: (() => Promise<void>)[] = []
  let gone = false
  const no = (what: string) => async (): Promise<never> => { throw new Stop(`A release that runs cannot be ${what} from outside. This has to be tried before it is packed.`) }
  return {
    id: at.hostname, driver: "trial", recipe: o.recipe,
    state: () => (gone ? "destroyed" : "ready"),
    async start() {},
    /** An address on this machine that leads to the trial. The front knows its places by name, so the name is put in here. */
    async open(service) {
      if (service !== o.front) throw new Stop("Only the part of a trial that gets visitors can be opened.")
      const to = (incoming: IncomingMessage) => ({ host: "127.0.0.1", port: Number(at.port || 80), method: incoming.method, path: incoming.url, headers: { ...incoming.headers, host: at.host } })
      const server = createServer((incoming, response) => {
        const out = request(to(incoming), answer => { response.writeHead(answer.statusCode ?? 502, answer.rawHeaders.flatMap((_, i, all) => (i % 2 ? [] : [[all[i]!, all[i + 1]!] as [string, string]]))); answer.pipe(response) })
        out.on("error", () => { if (!response.headersSent) response.writeHead(502); response.end() })
        response.on("close", () => out.destroy())
        incoming.pipe(out)
      })
      server.on("connection", socket => { open.add(socket); socket.on("close", () => open.delete(socket)) })
      server.on("upgrade", (incoming, socket, head) => {
        const out = request(to(incoming))
        out.on("upgrade", (answer, other, first) => {
          socket.write(`HTTP/1.1 101 Switching Protocols\r\n${answer.rawHeaders.map((part, i) => (i % 2 ? `${part}\r\n` : `${part}: `)).join("")}\r\n`)
          if (first.length) socket.write(first)
          if (head.length) other.write(head)
          other.on("error", () => socket.destroy())
          socket.on("error", () => other.destroy())
          other.pipe(socket).pipe(other)
        })
        out.on("response", () => socket.destroy())
        out.on("error", () => socket.destroy())
        out.end()
      })
      await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve) })
      ends.push(() => new Promise(resolve => { for (const socket of open) socket.destroy(); server.close(() => resolve()) }))
      const { port } = server.address() as AddressInfo
      return { url: `http://127.0.0.1:${port}`, host: "127.0.0.1", port }
    },
    logs: async service => o.logs?.(service) ?? "",
    exec: no("given a command"), writeFile: no("written to"), readFile: no("read"),
    /** Only closes the ways to it. The trial itself ends by its own time. */
    async destroy() { gone = true; for (const end of ends.splice(0)) await end() },
  }
}
