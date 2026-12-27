// Texts that strangers choose. A person can write what they like into an issue, as long as they like, and the service has one thread.

import { expect, test } from "bun:test"
import { redactOutside } from "../../src/loop/redact"

test("a long text without a break in it takes no longer than any other", () => {
  const slow: string[] = []
  for (const one of ["a", "A", "0", "-", "_", ".", ":", "/", "@", "=", "+", " ", "\n", "\"", "e", "s"]) {
    const text = one.repeat(256_000), begun = performance.now()
    redactOutside(text)
    // The first time also pays for reading the patterns, so what took long is tried again.
    let took = performance.now() - begun
    if (took >= 50) { const again = performance.now(); redactOutside(text); took = performance.now() - again }
    if (took >= 50) slow.push(`${JSON.stringify(one)}: ${took.toFixed(0)} ms`)
  }
  expect(slow).toEqual([])
}, 60_000)

test("keys, passwords and addresses go, also from the middle of a long word, and the rest stays as it was", () => {
  // Put together here, so that no file of this repository has something in it that looks like a real key.
  const token = ["eyJhbGciOiJIUzI1NiJ9", "eyJzdWIiOiIxMjM0NTY3ODkwIn0", "dozjgNryP4J3jVmNHl0w5N"].join("."), key = `sk-${"a1B2".repeat(6)}`
  const cases: [string, string][] = [
    [`Sign in with ${token} now`, "Sign in with [token removed] now"], [`x.${token}`, "x.[token removed]"], [`The key ${key} is refused`, "The key [key removed] is refused"], ["Write to piet@example.org please", "Write to [address removed] please"],
    ["Authorization: Bearer abcdefgh12345678", "Authorization: [removed] [removed]"], ["postgres://shop:hunter2@db.example/shop", "postgres://[removed]@db.example/shop"], ["password=hunter2 and more", "password=[removed] and more"], ["password: \"two words\" and more", "password: [removed] and more"],
  ]
  for (const [text, clean] of cases) expect(redactOutside(text)).toBe(clean)
  for (const text of ["Customers can pay on Fridays", "Node.js 24 and a.b.c", "The page example.org/a?b=c", "10 @ 5 euros", "a - b"]) expect(redactOutside(text)).toBe(text)
})
