import { expect, test } from "bun:test"
import { exclusive, guards, matches, overlaps, pathFault } from "../../src/core"

test("two globs overlap when one file could match both", () => {
  const yes: [string, string][] = [
    ["src/a.ts", "src/a.ts"], ["src/**", "src/a/b.ts"], ["src/**", "src/*.ts"], ["src/*/x.ts", "src/a/*.ts"], ["**/x.ts", "src/**"], ["src/{a,b}.ts", "src/b.ts"], ["src/{a/x,b}.ts", "src/a/*.ts"],
    ["src/a?.ts", "src/ab.ts"], ["app/[id]/page.ts", "app/*/page.ts"], ["app/[id]/page.ts", "app/i/page.ts"], ["a*c.ts", "ab*.ts"], ["src/A.ts", "src/a.ts"], ["src/caf\u00e9.ts", "src/cafe\u0301.ts"], ["src/**/x.ts", "src/x.ts"],
  ]
  const no: [string, string][] = [["src/a.ts", "src/b.ts"], ["src/**", "test/**"], ["src/*.ts", "src/a/b.ts"], ["src/*.ts", "src/*.css"], ["src/{a,b}.ts", "src/c.ts"], ["a*.ts", "b*.ts"], ["src/a?.ts", "src/a.ts"]]
  for (const [a, b] of yes) { expect([a, b, overlaps(a, b)]).toEqual([a, b, true]); expect(overlaps(b, a)).toBe(true) }
  for (const [a, b] of no) { expect([a, b, overlaps(a, b)]).toEqual([a, b, false]); expect(overlaps(b, a)).toBe(false) }
})

test("no file ever matches two globs that are said not to overlap", () => {
  let seed = 7
  const next = (n: number): number => (seed = (seed * 48271) % 2147483647) % n
  const pick = <T>(items: T[]): T => items[next(items.length)]!
  const part = () => pick(["a", "b", "ab", "*", "**", "a*", "*b", "?", "{a,b}", "[ab]", "a?"])
  const glob = () => Array.from({ length: 1 + next(3) }, part).join("/")
  const files = ["a", "b", "ab", "aa", "a/a", "a/b", "ab/b", "b/ab", "a/b/a", "ab/a/b", "b/b/b", "aa/ab/b"]
  let apart = 0
  for (let n = 0; n < 4000; n++) {
    const a = glob(), b = glob()
    if (overlaps(a, b)) continue
    apart++
    for (const file of files) if (matches(file, [a]) && matches(file, [b])) throw new Error(`${file} matches ${a} and ${b}`)
  }
  expect(apart).toBeGreaterThan(500)
})

test("paths that leave the repository or play tricks are refused", () => {
  for (const path of ["", " ", "/etc/passwd", "~/x", "../x", "src/../x", "src//x", "src/", "./x", "C:/x", "!src/x", "src\\x", "a\0b", ".git/config", "src/.GIT/x", "{a", "{a,b}{a,b}{a,b}{a,b}{a,b}{a,b}{a,b}"]) expect([path, pathFault(path) !== null]).toEqual([path, true])
  for (const path of ["src/a.ts", "src/**", "app/[id]/page.tsx", ".github/x.yml", "src/{a,b}.ts"]) expect([path, pathFault(path)]).toEqual([path, null])
})

test("an allowed path is exact and a protected one covers every spelling", () => {
  expect(matches("src/A.ts", ["src/a.ts"])).toBe(false)
  expect(guards(["docs/Promises.md"], "docs/PROMISES.md")).toBe(true)
  expect(guards([".daychain/**"], ".Daychain/project.yaml")).toBe(true)
  expect(matches("app/[id]/page.ts", ["app/[id]/page.ts"])).toBe(true)
  // A glob that starts with "!" would otherwise match everything else.
  expect(matches("src/a.ts", ["!zzz"])).toBe(false)
})

test("shared files take no claim, but a wide glob around one still does", () => {
  expect(exclusive(["src/index.ts", "src/a.ts"], ["src/index.ts"])).toEqual(["src/a.ts"])
  expect(exclusive(["docs/a.md"], ["docs/**"])).toEqual([])
  expect(exclusive(["src/**"], ["src/index.ts"])).toEqual(["src/**"])
})

test("a path matches a folder pattern, a hidden file and a choice, and nothing beside them", () => {
  expect(matches("src/a/b.ts", ["src/**"])).toBe(true)
  expect(matches("src/a/b.ts", ["src/"])).toBe(true)
  expect(matches("src/.env", ["src/*"])).toBe(true)
  expect(matches("a/c.ts", ["a/{b,c}.ts"])).toBe(true)
  expect(matches("src/a/b.ts", ["src/*", "srcs/**"])).toBe(false)
  expect(matches("src/a.ts", [])).toBe(false)
})

test("two patterns overlap exactly when one path can match both", () => {
  const yes: [string, string][] = [
    ["src/**", "src/a/b.ts"], ["src/**", "**/b.ts"], ["src/*.ts", "src/a.*"], ["**", "x"], ["a/**/z.ts", "a/z.ts"],
    ["src/{a,b}/**", "src/b/c.ts"], ["src/a?.ts", "src/ab.ts"], ["src/", "src/x.ts"], ["a*c.ts", "ab*.ts"], ["src/[ab].ts", "src/a.ts"], ["./src/a.ts", "src/a.ts"],
  ]
  const no: [string, string][] = [
    ["src/**", "test/**"], ["src/*.ts", "src/a/b.ts"], ["src/*.ts", "src/*.go"], ["src/{a,b}/**", "src/c/**"], ["src/ab.ts", "src/a.ts"], ["a*x.ts", "a*y.ts"], ["src", "src/a.ts"],
  ]
  for (const [a, b] of yes) expect([a, b, overlaps(a, b), overlaps(b, a)]).toEqual([a, b, true, true])
  for (const [a, b] of no) expect([a, b, overlaps(a, b), overlaps(b, a)]).toEqual([a, b, false, false])
})

test("a hostile pattern stays quick", () => {
  const from = performance.now()
  overlaps("**/a*a*a*a*a*b/".repeat(30), "a".repeat(200) + "/" + "**/".repeat(60))
  overlaps("{a,b}".repeat(40), "x")
  expect(performance.now() - from).toBeLessThan(500)
})
