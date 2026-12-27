import { expect, test } from "bun:test"
import { createGuard } from "../../src/memory/guard"

const guard = createGuard({ maxBytes: 2000, privateTerms: () => ["Bluebird Ltd"] })
// Put together at run time, so no scanner takes this file for a leak.
const join = (...parts: string[]) => parts.join("")

test("well-known keys are refused, and the answer does not repeat them", () => {
  const keys = [
    join("AKIA", "IOSFODNN7EXAMPLE"),
    join("ghp_", "a1B2".repeat(9)),
    join("github_pat_", "a1B2_".repeat(6)),
    join("glpat-", "a1B2".repeat(5)),
    join("xoxb-", "123456789012-abcdef"),
    join("sk_live_", "a1B2".repeat(6)),
    join("sk-ant-", "api03-", "a1B2".repeat(6)),
    join("sk-", "a1B2".repeat(8)),
    join("AIza", "a1B2".repeat(9)),
    join("npm_", "a1B2".repeat(9)),
    join("hf_", "a1B2".repeat(9)),
    join("eyJhbGciOiJI", ".", "eyJzdWIiOiIx", ".", "SflKxwRJSMeKKF2"),
    join("-----BEGIN OPENSSH ", "PRIVATE KEY-----\nabc"),
    join("postgres://app:", "hunter22", "@db.example.com/x"),
    join("Authorization: Bearer ", "a1B2".repeat(8)),
  ]
  for (const key of keys) {
    const refused = guard(`Use this: ${key} for the test.`)
    expect([key, refused?.reason]).toEqual([key, "secret"])
    expect(refused!.detail).not.toContain(key.slice(0, 12))
  }
})

test("a value given to something called a password, key or token is refused", () => {
  for (const text of ["password: Tr0ub4dor", 'DB_PASSWORD="correct-horse-9"', "api_key = 9f8e7d6c5b4a", "the password is Sunshine42", "clientSecret: 'q8Zp3Lm9Xv2'", "value = aB3dE5fG7hJ9kL2mN4pQ6rS8tU0v"])
    expect([text, guard(text)?.reason]).toEqual([text, "secret"])
})

test("invisible marks and wide letters do not hide a key", () => {
  const key = join("AKIA", "IOSFODNN7EXAMPLE")
  expect(guard(key.slice(0, 8) + "\u200b" + key.slice(8))?.reason).toBe("secret")
  expect(guard([...key].map(letter => String.fromCodePoint(letter.codePointAt(0)! + 0xfee0)).join(""))?.reason).toBe("secret")
})

test("paths on someone's own machine and private names are refused", () => {
  for (const text of ["see /Users/ann/project/a.ts", "in /home/ann", "file:///Users/ann/x", "C:\\Users\\ann\\x", "from ~/notes/x", "on /Volumes/Disk/x", "sold by BLUEBIRD ltd"]) expect([text, guard(text)?.reason]).toEqual([text, "secret"])
  expect(guard("sold by Bluebird Ltd")!.detail).not.toMatch(/bluebird/i)
})

test("ordinary technical writing passes", () => {
  for (const text of [
    "The token is checked on every call, and the password field is never logged.",
    "Set `password: <your password>` or `token=${TOKEN}` in the profile; apiKey: process.env.KEY.",
    "commit: 9fceb02d0ae598e95dc970b74767f19372d61af8 fixed src/users/home.ts:42.",
    "sha256 = 2c26b46b68ffc68ff99b453c1d30413413422d706483bfa0f98a5e886266e7ae",
    "GET https://example.com/home/settings answers 200; the route is /users/:id.",
    "const createUserSessionManager = buildSessionManagerForWorkspaceMembers",
    "auth: required, tokens: { fresh: 1, cached: 2 }, secret: string",
  ])
    expect([text, guard(text)]).toEqual([text, null])
})

test("a long text is refused as too long only when nothing private is in it", () => {
  expect(guard("word ".repeat(500))).toMatchObject({ reason: "too_large", detail: expect.stringContaining("The limit is 1 KB") })
  expect(guard("word ".repeat(500) + "password: Tr0ub4dor")?.reason).toBe("secret")
  expect(guard("x".repeat(2 * 1024 * 1024))?.reason).toBe("too_large")
})

test("when the private names cannot be read, nothing is let through", () => {
  const broken = createGuard({ maxBytes: 100, privateTerms: () => { throw new Error("no file") } })
  expect(broken("harmless")).toMatchObject({ reason: "secret", detail: expect.stringContaining("could not check") })
  expect(createGuard({ maxBytes: 100, privateTerms: () => [undefined as unknown as string] })("harmless")?.reason).toBe("secret")
})

test("a large hostile text is checked quickly", () => {
  const from = performance.now()
  const wide = createGuard({ maxBytes: 1024 * 1024, privateTerms: () => [] })
  for (const piece of ["a:", "eyJ", "/Users", "password ", "http://a:", "--", "a.", "is "]) wide(piece.repeat(Math.floor(200_000 / piece.length)))
  expect(performance.now() - from).toBeLessThan(3000)
})
