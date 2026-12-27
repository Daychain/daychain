// The proof that the program on the port is the service of a state folder.

import { afterAll, expect, test } from "bun:test"
import { createHmac } from "node:crypto"
import { readFileSync, statSync, writeFileSync } from "node:fs"
import { askProof, keyFile, NONCE, startProof } from "../src/proof"
import { removeTempDirs, tempDir } from "./helpers"

afterAll(removeTempDirs)

/** A program on a free port that answers the health route with what `body` makes of the nonce, and notes what it was sent. */
function listener(body: (nonce: string) => unknown, status = 200) {
  const seen: { path: string; authorization: string | null }[] = []
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(req) {
      const url = new URL(req.url)
      seen.push({ path: url.pathname + url.search, authorization: req.headers.get("authorization") })
      const answer = body(url.searchParams.get("nonce") ?? "")
      return typeof answer === "string" ? new Response(answer, { status }) : Response.json(answer, { status })
    },
  })
  return { url: `http://127.0.0.1:${server.port}`, seen, stop: () => server.stop(true) }
}

test("the proof is HMAC-SHA-256 of the nonce with a key that only the state folder holds", () => {
  const home = tempDir()
  const prove = startProof(home)
  expect(statSync(keyFile(home)).mode & 0o777).toBe(0o600)
  const key = readFileSync(keyFile(home), "utf8").trim()
  expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/)
  expect(prove("0123456789abcdefghij")).toBe(createHmac("sha256", key).update("0123456789abcdefghij").digest("hex"))
  // Every start has a key of its own, so an answer recorded from an earlier run proves nothing later.
  startProof(home)
  expect(readFileSync(keyFile(home), "utf8").trim()).not.toBe(key)

  // The desktop app computes the same in Rust. Both sides are held to this one answer.
  expect(createHmac("sha256", "k".repeat(43)).update("0123456789abcdefghij").digest("hex")).toBe("ffd04fce69d92c9b823bd3a12c36f25b3059cf584407a089a81a125b61de9106")
  expect(NONCE.test("0123456789abcdefghij")).toBe(true)
  for (const bad of ["short", "has space in it 1234", "x".repeat(65), "semi;colon;semi;colon"]) expect(NONCE.test(bad)).toBe(false)
})

test("only the service that holds the key is taken for the service", async () => {
  const home = tempDir()
  const prove = startProof(home)
  const healthy = (proof: unknown) => ({ ok: true, version: "1.2.3", protocol: 1, proof })

  const real = listener(nonce => healthy(prove(nonce)))
  expect(await askProof(real.url, home)).toEqual({ state: "up", version: "1.2.3", protocol: 1 })
  // The question carries a fresh nonce and nothing that opens the service.
  expect(real.seen).toHaveLength(1)
  expect(real.seen[0]!.path).toMatch(/^\/api\/health\?nonce=[A-Za-z0-9_-]{32}$/)
  expect(real.seen[0]!.authorization).toBeNull()
  await askProof(real.url, home)
  expect(real.seen[1]!.path).not.toBe(real.seen[0]!.path)
  real.stop()

  // Everything a program without the key can answer.
  const recorded = prove("0123456789abcdefghij")
  for (const body of [
    () => ({ ok: true, version: "1.2.3", protocol: 1 }),
    () => healthy(recorded),
    () => healthy("0".repeat(64)),
    () => healthy(7),
    (nonce: string) => healthy(createHmac("sha256", "another key").update(nonce).digest("hex")),
    (nonce: string) => ({ ok: false, version: "1.2.3", protocol: 1, proof: prove(nonce) }),
    () => "<html>hello</html>",
  ]) {
    const other = listener(body)
    expect(await askProof(other.url, home)).toEqual({ state: "other" })
    other.stop()
  }
  const refusing = listener(nonce => healthy(prove(nonce)), 503)
  expect(await askProof(refusing.url, home)).toEqual({ state: "other" })
  refusing.stop()

  // The right answer proves nothing to a folder that has no key, or another one.
  const again = listener(nonce => healthy(prove(nonce)))
  expect(await askProof(again.url, tempDir())).toEqual({ state: "other" })
  writeFileSync(keyFile(home), "a key that was swapped in\n")
  expect(await askProof(again.url, home)).toEqual({ state: "other" })
  again.stop()

  // Nothing listening is "down", not "other".
  expect(await askProof(again.url, home)).toEqual({ state: "down" })
})
