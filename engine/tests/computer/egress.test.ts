import { expect, test } from "bun:test"
import { Duplex, duplexPair } from "node:stream"
import { connect as tlsConnect } from "node:tls"
import { readClientHello } from "../../src/computer/client-hello.ts"
import { isPublicAddress, serveOutgoing, type Network } from "../../src/computer/egress.ts"

/** The first bytes a real TLS client sends for this name. */
function greeting(servername: string): Promise<Buffer> {
  return new Promise((resolve) => {
    const [near, far] = duplexPair()
    far.once("data", (bytes: Buffer) => {
      resolve(bytes)
      near.destroy()
    })
    tlsConnect({ socket: near, servername }).on("error", () => {})
  })
}

/** Sends `parts` through the proxy, and returns what came back and what reached the server. */
async function visit(parts: (string | Buffer)[], addresses = ["93.184.216.34"]) {
  const reached: string[] = []
  let sent = Buffer.alloc(0)
  const network: Network = {
    resolve: async () => addresses,
    connect: async (address, port) => {
      reached.push(`${address}:${port}`)
      return new Duplex({
        read() {},
        write(chunk: Buffer, _encoding, done) {
          sent = Buffer.concat([sent, chunk])
          this.push("answer")
          this.push(null)
          done()
        },
      })
    },
  }
  const [client, inside] = duplexPair()
  let answer = ""
  client.on("data", (chunk: Buffer) => (answer += chunk.toString("latin1")))
  client.on("error", () => {})
  const served = serveOutgoing(inside, new Set(["good.example.com"]), network)
  for (const part of parts) {
    client.write(part)
    await Bun.sleep(5)
  }
  client.end()
  await served
  await Bun.sleep(5)
  return { answer, reached, sent }
}

const ask = (target: string) => `CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`

test("an allowed host is connected, in whatever pieces the greeting arrives", async () => {
  const hello = await greeting("good.example.com")
  const { answer, reached, sent } = await visit([ask("good.example.com:443"), hello.subarray(0, 3), hello.subarray(3, 60), hello.subarray(60)])
  expect(reached).toEqual(["93.184.216.34:443"])
  expect(answer).toBe("HTTP/1.1 200 Connected\r\n\r\nanswer")
  expect(sent.equals(hello)).toBe(true)
})

test.each([
  ["another host", ask("evil.example.com:443"), "not in this project's allowHosts"],
  ["a host that ends the same", ask("xgood.example.com:443"), "not in this project's allowHosts"],
  ["another port", ask("good.example.com:22"), "Only port 443"],
  ["an address", ask("169.254.169.254:443"), "not in this project's allowHosts"],
  ["plain HTTP", "GET http://good.example.com/ HTTP/1.1\r\n\r\n", "Only HTTPS"],
])("%s is refused before anything is connected", async (_what, request, reason) => {
  const { answer, reached } = await visit([request])
  expect(answer).toStartWith("HTTP/1.1 403")
  expect(answer).toContain(reason)
  expect(reached).toEqual([])
})

test("an allowed name that leads to a private address is refused", async () => {
  const { answer, reached } = await visit([ask("good.example.com:443")], ["127.0.0.1", "10.0.0.5", "fd00:ec2::254"])
  expect(answer).toContain("does not lead to a public address")
  expect(reached).toEqual([])
})

test("another site on the same address cannot be asked for", async () => {
  for (const sneaky of [await greeting("evil.example.com"), Buffer.from("GET / HTTP/1.1\r\nHost: evil.example.com\r\n\r\n")]) {
    const { answer, sent } = await visit([ask("good.example.com:443"), sneaky])
    expect(answer).toBe("HTTP/1.1 200 Connected\r\n\r\n")
    expect(sent).toHaveLength(0)
  }
})

test("a greeting that hides its real server name is recognised", async () => {
  const hello = await greeting("good.example.com")
  expect(readClientHello(hello)).toEqual({ state: "complete", serverName: "good.example.com", encryptedName: false })
  // Append an empty Encrypted Client Hello extension and correct the three lengths around it.
  const hidden = Buffer.concat([hello, Buffer.from([0xfe, 0x0d, 0, 0])])
  hidden.writeUInt16BE(hidden.readUInt16BE(3) + 4, 3)
  hidden.writeUIntBE(hidden.readUIntBE(6, 3) + 4, 6, 3)
  let at = 5 + 4 + 34
  at += 1 + hidden[at]!
  at += 2 + hidden.readUInt16BE(at)
  at += 1 + hidden[at]!
  hidden.writeUInt16BE(hidden.readUInt16BE(at) + 4, at)
  expect(readClientHello(hidden)).toMatchObject({ state: "complete", encryptedName: true })
  expect((await visit([ask("good.example.com:443"), hidden])).sent).toHaveLength(0)
})

test("only public addresses count as public", () => {
  const no = ["127.0.0.1", "10.1.2.3", "172.17.0.2", "192.168.5.2", "169.254.169.254", "100.100.100.200", "0.0.0.0", "224.0.0.1", "::1", "::", "fe80::1", "fd00:ec2::254", "::ffff:127.0.0.1", "64:ff9b::7f00:1", "2002:7f00:1::"]
  expect(no.filter(isPublicAddress)).toEqual([])
  expect(["1.1.1.1", "104.16.6.34", "2606:4700:4700::1111"].every(isPublicAddress)).toBe(true)
})
