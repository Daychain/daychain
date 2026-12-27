// The only way out of the tester's browser: a proxy on loopback that knows the
// ports of the product and nothing else. Because it is the browser's network,
// it also holds for redirects, workers, sockets and anything else a page can do.

import { createServer, connect, type Socket } from "node:net"
import type { Computer } from "../../computer/contract.ts"

const mostHeadBytes = 64 * 1024
const headMs = 30_000
/** The names under which a product on this machine can be opened. */
export const ownHosts = ["localhost", "127.0.0.1", "[::1]"]
/** Chromium asks this for itself on every page with a field. The page has no part in it. */
const ofTheBrowser = "content-autofill.googleapis.com:443"
/** Every byte may end up in the recordings on this machine. */
const mostBytes = 200 * 1024 ** 2

export type Gate = { port: number; close(): void }

/**
 * Pages use the addresses the product itself uses: localhost and the port inside
 * the computer. `refused` hears about every other address that a page tried, and
 * `tooMuch` hears, once, that the page has moved more data than it may.
 */
export async function openGate(computer: Computer, refused: (method: string, address: string) => void, tooMuch: (reason: string) => void): Promise<Gate> {
  const doors = new Map<string, number>()
  for (const service of computer.recipe.services) {
    if (service.port === null) continue
    const { port } = await computer.open(service.name)
    for (const host of ownHosts) doors.set(`${host}:${service.port}`, port)
  }

  let moved = 0
  const count = (chunk: Buffer) => {
    const before = moved
    moved += chunk.length
    if (moved > mostBytes) for (const socket of sockets) socket.destroy()
    if (moved > mostBytes && before <= mostBytes) tooMuch(`The page loaded or sent more than ${mostBytes / 1024 ** 2} MB.`)
  }

  const sockets = new Set<Socket>()
  const keep = (socket: Socket) => {
    sockets.add(socket)
    socket.on("close", () => sockets.delete(socket))
    // Broken connections are normal here; the browser reports them to the page.
    socket.on("error", () => socket.destroy())
  }

  const server = createServer((browser) => {
    keep(browser)
    browser.setTimeout(headMs, () => browser.destroy())
    let head: Buffer = Buffer.alloc(0)
    const read = (chunk: Buffer) => {
      head = Buffer.concat([head, chunk])
      const end = head.indexOf("\r\n\r\n")
      if (end < 0) {
        if (head.length > mostHeadBytes) browser.destroy()
        return
      }
      browser.off("data", read)
      browser.pause()
      browser.setTimeout(0)
      forward(browser, head.subarray(0, end).toString("latin1"), head.subarray(end + 4))
    }
    browser.on("data", read)
  })

  function forward(browser: Socket, head: string, rest: Buffer): void {
    const [first = "", ...headers] = head.split("\r\n")
    const [method = "", target = ""] = first.split(" ")
    const tunnel = method === "CONNECT"
    const address = tunnel ? URL.parse(`http://${target}`) : URL.parse(target)
    const door = address?.protocol === "http:" ? doors.get(`${address.hostname}:${address.port || "80"}`) : undefined
    if (address === null || door === undefined) {
      if (target !== ofTheBrowser) refused(method.slice(0, 20), target.slice(0, 2000))
      const text = "This address is outside the product. The tester's browser cannot open it."
      browser.end(`HTTP/1.1 403 Forbidden\r\nContent-Type: text/plain\r\nContent-Length: ${text.length}\r\nConnection: close\r\n\r\n${text}`)
      return
    }
    const product = connect(door, "127.0.0.1", () => {
      if (tunnel) browser.write("HTTP/1.1 200 Connection established\r\n\r\n")
      else {
        // One request per connection, so that the next one is checked too. A product
        // that keeps it open anyway only gets to answer for itself.
        const kept = headers.filter((line) => !/^(proxy-[a-z-]+|connection|keep-alive):/i.test(line))
        product.write([`${method} ${address.pathname}${address.search} HTTP/1.1`, ...kept, "Connection: close", "", ""].join("\r\n"), "latin1")
      }
      product.write(rest)
      browser.on("data", count)
      product.on("data", count)
      browser.pipe(product).pipe(browser)
    })
    keep(product)
    browser.on("close", () => product.destroy())
    product.on("close", () => browser.destroySoon())
  }

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject)
    server.listen(0, "127.0.0.1", resolve)
  })
  return {
    port: (server.address() as { port: number }).port,
    close() {
      server.close()
      for (const socket of sockets) socket.destroy()
    },
  }
}
