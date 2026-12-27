// The only way out of a computer that names allowHosts. It runs on this machine,
// outside the computer, and answers CONNECT for exact host names on port 443.
// The computer itself has no network, so ignoring this proxy leads nowhere.
import { lookup } from "node:dns/promises"
import { BlockList, connect, isIPv6 } from "node:net"
import type { Duplex } from "node:stream"
import { pipeline } from "node:stream/promises"
import { readClientHello } from "./client-hello.ts"

export type Network = {
  resolve(host: string): Promise<string[]>
  connect(address: string, port: number): Promise<Duplex>
}

const internet: Network = {
  resolve: async (host) => (await lookup(host, { all: true })).map((entry) => entry.address),
  connect: (address, port) =>
    new Promise((resolve, reject) => {
      const socket = connect({ host: address, port, allowHalfOpen: true })
      socket.setTimeout(15_000, () => socket.destroy(new Error("no answer within 15 seconds")))
      socket.once("error", reject)
      socket.once("connect", () => {
        socket.setTimeout(0)
        socket.off("error", reject)
        socket.on("error", () => {})
        resolve(socket)
      })
    }),
}

const special = new BlockList()
for (const [network, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16],
  ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3],
] as const) special.addSubnet(network, prefix, "ipv4")
const publicV6 = new BlockList()
publicV6.addSubnet("2000::", 3, "ipv6")
for (const [network, prefix] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) {
  special.addSubnet(network, prefix, "ipv6")
}

/** False for this machine, private networks, cloud metadata and other special ranges. */
export function isPublicAddress(address: string): boolean {
  if (!isIPv6(address)) return !special.check(address, "ipv4")
  return publicV6.check(address, "ipv6") && !special.check(address, "ipv6")
}

/** Serves one connection made to the proxy inside the computer. Never rejects. */
export async function serveOutgoing(client: Duplex, allowed: ReadonlySet<string>, network = internet): Promise<void> {
  const timer = setTimeout(() => client.destroy(), 30_000)
  let server: Duplex | null = null
  try {
    const head = await readUntil(client, 8192, (bytes) => {
      const end = bytes.indexOf("\r\n\r\n")
      return end < 0 ? null : end + 4
    })
    const request = /^CONNECT ([A-Za-z0-9.-]+):(\d{1,5}) HTTP\/1\.[01]\r\n/.exec(head.toString("latin1"))
    if (!request) return refuse(client, "Only HTTPS connections can leave this computer.")
    const host = request[1]!.toLowerCase()
    if (request[2] !== "443") return refuse(client, "Only port 443 can be reached from this computer.")
    if (!allowed.has(host)) return refuse(client, `${host} is not in this project's allowHosts.`)

    const address = (await network.resolve(host)).find(isPublicAddress)
    if (!address) return refuse(client, `${host} does not lead to a public address.`)
    server = await network.connect(address, 443)
    client.write("HTTP/1.1 200 Connected\r\n\r\n")

    // Many sites share an address, so the name inside the TLS greeting has to match too.
    const greeting = await readUntil(client, 65_536, (bytes) => {
      const hello = readClientHello(bytes)
      if (hello.state === "incomplete") return null
      if (hello.state === "invalid" || hello.serverName !== host || hello.encryptedName) {
        throw new Error("The TLS server name does not match the requested host.")
      }
      return bytes.length
    })
    clearTimeout(timer)
    server.write(greeting)
    await Promise.all([pipeline(client, server), pipeline(server, client)])
  } catch {
    client.destroy()
    server?.destroy()
  } finally {
    clearTimeout(timer)
  }
}

function refuse(client: Duplex, reason: string): void {
  const body = `${reason}\n`
  client.end(`HTTP/1.1 403 Forbidden\r\nContent-Type: text/plain\r\nContent-Length: ${body.length}\r\nConnection: close\r\n\r\n${body}`)
  client.resume()
}

/** Reads until `find` returns how many bytes belong together, and puts the rest back. */
function readUntil(stream: Duplex, limit: number, find: (bytes: Buffer) => number | null): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    let bytes: Buffer = Buffer.alloc(0)
    const settle = (result: Buffer | Error) => {
      stream.off("readable", read)
      stream.off("close", closed)
      stream.off("end", closed)
      if (result instanceof Error) reject(result)
      else resolve(result)
    }
    const closed = () => settle(new Error("The connection closed early."))
    const read = () => {
      for (let chunk = stream.read() as Buffer | null; chunk !== null; chunk = stream.read() as Buffer | null) {
        bytes = Buffer.concat([bytes, chunk])
        try {
          const length = find(bytes)
          if (length !== null) {
            if (length < bytes.length) stream.unshift(bytes.subarray(length))
            return settle(bytes.subarray(0, length))
          }
          if (bytes.length > limit) return settle(new Error("Too much data."))
        } catch (error) {
          return settle(error as Error)
        }
      }
    }
    stream.on("readable", read)
    stream.on("close", closed)
    stream.on("end", closed)
    read()
  })
}
