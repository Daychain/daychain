// Work that comes from outside and goes out again, in a real repository.

import { afterEach, expect, test } from "bun:test"
import { layOut, readOutside, reverseOf, tipIn } from "../../src/git/outside"
import { parsePatch } from "../../src/git/patch"
import { bench, type Bench } from "./helpers"

let b: Bench
afterEach(() => b.close())
const NOTHING = parsePatch(""), files = (patch: { files: { path: string }[] }): string[] => patch.files.map(file => file.path)

test("a branch and a patch are both read as what was changed since they left the engine's branch", async () => {
  b = bench()
  const repository = await b.open(), head = await repository.head()
  b.git("checkout", "-q", "-b", "mine")
  b.commit("one", { "a.txt": "one\nTWO\nthree\n" })
  const tip = b.commit("two", { "new file.txt": "hello\n" })
  const branch = await readOutside(repository.host, { branch: "mine" }, head)
  if (!branch.ok) throw new Error(branch.why)
  expect([branch.base, files(branch.patch)]).toEqual([head, ["a.txt", "new file.txt"]])
  // As git writes it for a person, with names it shortens and no word about where it was made.
  const patch = await readOutside(repository.host, { patch: b.git("diff", head, "mine") }, head)
  expect(patch).toMatchObject({ ok: true, base: head })
  expect((patch as any).patch.digest).toBe(branch.patch.digest)
  // A patch on that branch counts with everything that was on it already, so it does not need the branch any more.
  b.git("checkout", "-q", "-b", "more"); b.commit("three", { "third.txt": "3\n" })
  const more = await readOutside(repository.host, { patch: b.git("diff", tip, "more"), commit: tip }, head)
  expect(more).toMatchObject({ ok: true, base: head })
  expect(files((more as any).patch)).toEqual(["a.txt", "new file.txt", "third.txt"])
})

test("what cannot be used is refused with a sentence, and nothing of the repository changes", async () => {
  b = bench()
  const repository = await b.open(), head = await repository.head(), before = b.git("for-each-ref")
  const why = async (base: Parameters<typeof readOutside>[1]): Promise<string> => { const read = await readOutside(repository.host, base, head); return read.ok ? `read: ${files(read.patch)}` : read.why }
  for (const name of ["none", "--output=x", "../main", "refs/heads/main", "a b", ""]) expect(await why({ branch: name })).toContain("There is no branch")
  expect(await why({ patch: "" })).toContain("empty")
  expect(await why({ patch: "nonsense" })).toContain("does not fit")
  expect(await why({ patch: "diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n@@ -1 +1 @@\n-other\n+line\n" })).toContain("does not fit")
  expect(await why({ patch: "x", commit: "0".repeat(40) })).toContain("not in the project's repository")
  expect(await why({ patch: "x", commit: "HEAD" })).toContain("not in the project's repository")
  // A link would let a later step write somewhere else.
  expect(await why({ patch: "diff --git a/l b/l\nnew file mode 120000\n--- /dev/null\n+++ b/l\n@@ -0,0 +1 @@\n+/etc/passwd\n\\ No newline at end of file\n" })).toContain("cannot be used")
  expect(await why({ patch: "diff --git a/.git/config b/.git/config\nnew file mode 100644\n--- /dev/null\n+++ b/.git/config\n@@ -0,0 +1 @@\n+x\n" })).toMatch(/does not fit|cannot be used/)
  expect(b.git("for-each-ref")).toBe(before)
})

test("a merged change is turned around with its tests, also when others changed other lines since", async () => {
  b = bench()
  const repository = await b.open(), start = await repository.head()
  const made = (path: string, text: string) => { b.git("checkout", "-q", "--detach", "agents"); b.write({ [path]: text }); b.git("add", "-A"); const patch = parsePatch(b.git("diff", "--cached", "--full-index", "--binary") + "\n"); b.git("reset", "-q", "--hard"); return patch }
  const landed = await repository.land({ task: "T1", attempt: 1, title: "Second line", model: "m", expected: start, tests: made("a.test", "expect\n"), code: made("a.txt", "one\nTWO\nthree\n") })
  if (!landed.ok) throw new Error(landed.reason)
  const at = { task: "T1", commit: landed.commit }, back = await reverseOf(repository.host, at, landed.commit)
  expect(back).toMatchObject({ base: landed.commit, conflicts: [] })
  expect(files(back.patch)).toEqual(["a.test", "a.txt"])
  const later = await repository.land({ task: "T2", attempt: 2, title: "A fourth", model: "m", expected: landed.commit, tests: null, code: made("b.txt", "other\n") })
  if (!later.ok) throw new Error(later.reason)
  const moved = await reverseOf(repository.host, at, later.commit)
  expect(moved).toMatchObject({ base: later.commit, conflicts: [] })
  expect(files(moved.patch)).toEqual(["a.test", "a.txt"])
  // The first commit of the branch is not taken along with a task that had no tests.
  expect(files((await reverseOf(repository.host, { task: "T2", commit: later.commit }, later.commit)).patch)).toEqual(["b.txt"])
  const over = await repository.land({ task: "T3", attempt: 3, title: "Over it", model: "m", expected: later.commit, tests: null, code: made("a.txt", "one\n2\nthree\n") })
  if (!over.ok) throw new Error(over.reason)
  expect(await reverseOf(repository.host, at, over.commit)).toMatchObject({ conflicts: ["a.txt"] })
})

test("the work so far lies on a branch of its own, and nobody's branch is ever written over", async () => {
  b = bench()
  const repository = await b.open(), head = await repository.head(), patch = parsePatch(`diff --git a/n.txt b/n.txt\nnew file mode 100644\nindex 0000000000000000000000000000000000000000..${"1".repeat(40)}\n--- /dev/null\n+++ b/n.txt\n@@ -0,0 +1 @@\n+hi\n`)
  const bare = await layOut(repository.host, { piece: "T1", head, patches: [], now: 1 })
  expect(bare).toEqual({ branch: "daychain-T1", commit: head })
  // Untouched it is used again. Once somebody worked on it, the next one gets another name.
  expect(await layOut(repository.host, { piece: "T1", head, patches: [], now: 2 })).toEqual(bare)
  const next = await layOut(repository.host, { piece: "T1", head, patches: [NOTHING, patch], now: 3 })
  expect(next.branch).toBe("daychain-T1-2")
  expect(b.git("show", "daychain-T1-2:n.txt")).toBe("hi")
  expect(b.git("rev-parse", "daychain-T1")).toBe(head)
  expect(await tipIn(repository.host, "daychain-T1-2")).toBe(next.commit)
  expect(await tipIn(repository.host, "gone")).toBeNull()
  expect(await repository.head()).toBe(head)
  expect(b.git("rev-parse", "--abbrev-ref", "HEAD")).toBe("main")
})
