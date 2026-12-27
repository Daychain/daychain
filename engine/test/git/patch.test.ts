import { afterEach, describe, expect, test } from "bun:test"
import { chmodSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { Patch } from "../../src/contract"
import { withScratch } from "../../src/git/command"
import { collision, nameProblem } from "../../src/git/names"
import { applyPatch, changedLines, contentFault, parsePatch, pickFiles, readable } from "../../src/git/patch"
import { bench, writeFiles, type Bench } from "./helpers"

const file = (path: string, hunk = "@@ -1 +1 @@\n-a\n+b\n", index = "index 1..2 100644") => `diff --git a/${path} b/${path}\n${index}\n--- a/${path}\n+++ b/${path}\n${hunk}`

describe("reading a patch", () => {
  test("counts by the hunk's own numbers, so content cannot pass for a header", () => {
    const text = file("x.txt", "@@ -1,3 +1,3 @@ fn\n-- old\n--- a/other\n+++ b/other\n+diff --git a/y b/y\n \n\\ No newline at end of file\n")
    const patch = parsePatch(text)
    expect(patch.files).toEqual([{ path: "x.txt", added: 2, removed: 2 }])
    expect(patch.digest).toBe(new Bun.CryptoHasher("sha256").update(text).digest("hex"))
  })

  test("an empty patch has no files", () => expect(parsePatch("").files).toEqual([]))

  const bad: [string, string, RegExp][] = [
    ["an absolute path", file("/etc/passwd"), /not a valid path/],
    ["a path that climbs", file("a/../../x"), /leaves the project/],
    ["a quoted path that climbs", 'diff --git "a/\\056\\056/x" "b/\\056\\056/x"\nindex 1..2 100644\n', /leaves the project/],
    ["git's own files", file(".git/config"), /git's own files/],
    ["git's own files with a trailing dot", file(".git./config"), /git's own files/],
    ["a stream of git's own files", file(".git::$INDEX_ALLOCATION/config"), /git's own files/],
    ["a rename", "diff --git a/x b/y\nsimilarity index 100%\nrename from x\nrename to y\n", /renames a file/],
    ["a copy hidden after the header", "diff --git a/x b/x\ncopy from x\ncopy to y\n", /cannot be read/],
    ["a new link", "diff --git a/x b/x\nnew file mode 120000\nindex 0..1\n--- /dev/null\n+++ b/x\n@@ -0,0 +1 @@\n+/etc/passwd\n", /link or a special file/],
    ["a link with new content", file("x", "@@ -1 +1 @@\n-a\n+/etc\n", "index 1..2 120000"), /link or a special file/],
    ["a submodule", "diff --git a/x b/x\nnew file mode 160000\nindex 0..1\n", /link or a special file/],
    ["two names for one file", "diff --git a/x b/x\nindex 1..2 100644\n--- a/x\n+++ b/y\n@@ -1 +1 @@\n-a\n+b\n", /two different files/],
    ["the same file twice", file("x") + file("x"), /appears twice/],
    ["a hunk that is cut off", file("x", "@@ -1,5 +1,5 @@\n-a\n+b\n"), /cut off/],
    ["a hunk with extra lines", file("x", "@@ -1 +1 @@\n-a\n+b\n+c\n"), /cannot be read/],
    ["text before the first file", "hello\n" + file("x"), /not in git's format/],
    ["junk in a binary part", "diff --git a/x b/x\nindex 1..2 100644\nGIT binary patch\nliteral 1\nhi there\n", /cannot be read/],
    ["a missing last line end", file("x").trimEnd(), /cut off/],
  ]
  test.each(bad)("refuses %s", (_, text, message) => expect(() => parsePatch(text)).toThrow(message))

  test("separates tests from code without changing either", () => {
    const patch = parsePatch(file("src/a") + file("test/a") + file("src/b"))
    expect(pickFiles(patch, (path) => path.startsWith("test/")).text).toBe(file("test/a"))
    expect(pickFiles(patch, (path) => !path.startsWith("test/")).text).toBe(file("src/a") + file("src/b"))
  })
})

describe("what a reviewer can read", () => {
  const binary = (path: string, bytes: number, kind = "new file mode 100644\nindex 0000000..1111111\n") => `diff --git a/${path} b/${path}\n${kind}GIT binary patch\nliteral ${bytes}\nzcmZQzfB*mh\n\nliteral 0\nHcmV?d00001\n\n`

  test("a text file that a zero byte turned into a binary one is refused, and so is a program", () => {
    for (const path of ["src/login.ts", "bin/tool", "src/data.png.js"]) expect(contentFault(parsePatch(file("a.ts") + binary(path, 40)), 800)).toMatchObject({ reason: "scope", detail: expect.stringContaining(path) })
  })

  test("a picture may come along, up to a size", () => {
    expect(contentFault(parsePatch(binary("docs/logo.png", 40_000)), 800)).toBeNull()
    expect(contentFault(parsePatch(binary("docs/logo.png", 4_000_000)), 800)).toMatchObject({ reason: "too_large" })
  })

  test("few lines can still be too much to read", () => {
    const long = parsePatch(file("src/a.ts", `@@ -1 +1 @@\n-a\n+${"x".repeat(50_000)}\n`))
    expect(long.files[0]!.added).toBe(1)
    expect(contentFault(long, 100)).toMatchObject({ reason: "too_large" })
    expect(contentFault(long, 800)).toBeNull()
  })

  test("a file that cannot be shown is named", () => {
    const shown = readable(parsePatch(file("src/a.ts") + binary("docs/logo.png", 40)))
    expect(shown).toContain(file("src/a.ts"))
    expect(shown).toContain("docs/logo.png\"\n(added: a binary file of 40 bytes. Its content cannot be shown here.)")
    expect(shown).not.toContain("zcmZQ")
  })

  test("the changed lines of one file, and nothing when they cannot be read", () => {
    const patch = parsePatch(file("a.json", "@@ -1,2 +1,2 @@\n keep\n--- old\n+++ new\n") + binary("b.png", 3))
    expect(changedLines(patch, "a.json")).toEqual(["-- old", "++ new"])
    expect(changedLines(patch, "b.png")).toBeNull()
    expect(changedLines(patch, "c")).toBeNull()
  })
})

test("names: what is fine and what two computers would mix up", () => {
  for (const good of ["a", ".gitignore", ".github/x", "a b", "-x", "é", "git~", "x.git", "日本"]) expect(nameProblem(good)).toBeNull()
  for (const wrong of ["", "a//b", "./a", "a/", "x/.git", "x/.Git /y", "GIT~2", "a\0b"]) expect(nameProblem(wrong)).not.toBeNull()
  expect(collision(["a/b", "a/c", "b"])).toBeNull()
  expect(collision(["src/a", "Src/b"])).toContain('"src" and "Src"')
  expect(collision(["stra\u00dfe", "STRASSE"])).not.toBeNull()
})

describe("with a repository", () => {
  const open: Bench[] = []
  const make = (files: Record<string, string>) => (open.push(bench(files)), open.at(-1)!)
  afterEach(() => open.splice(0).forEach((b) => b.close()))
  const lines = (n: number, change: Record<number, string> = {}) => Array.from({ length: n }, (_, i) => change[i + 1] ?? `line ${i + 1}`).join("\n") + "\n"

  async function patchOf(b: Bench, revision: string, edit: (tree: string) => void): Promise<Patch> {
    const repo = await b.open()
    const tree = join(b.dir, `tree-${crypto.randomUUID()}`)
    await repo.checkout(revision, [], tree)
    edit(tree)
    return repo.diff(revision, tree)
  }

  test("moves a change to a newer revision and names every conflict", async () => {
    const b = make({ "a.txt": lines(30), "b.txt": lines(3), "c.txt": lines(3), "d.txt": lines(3), "e.txt": lines(3) })
    const from = b.git("rev-parse", "HEAD")
    const patch = await patchOf(b, from, (t) => writeFiles(t, { "a.txt": lines(30, { 2: "mine" }) }))
    const near = b.commit("near", { "a.txt": lines(30, { 28: "theirs" }), "z.txt": "z\n" })
    const repo = await b.open()
    const moved = await repo.rebase(patch, from, near)
    if (!moved.ok) throw new Error("conflict")
    expect(moved.patch.files).toEqual([{ path: "a.txt", added: 1, removed: 1 }])
    const tree = join(b.dir, "moved")
    await repo.checkout(near, [moved.patch], tree)
    expect(await Bun.file(join(tree, "a.txt")).text()).toBe(lines(30, { 2: "mine", 28: "theirs" }))

    const wide = await patchOf(b, from, (t) => {
      writeFiles(t, { "a.txt": lines(30, { 2: "mine" }), "b.txt": lines(3, { 1: "mine" }), "new.txt": "mine\n", "e.txt": lines(3, { 1: "mine" }) })
      rmSync(join(t, "c.txt"))
    })
    rmSync(join(b.repo, "b.txt"))
    const far = b.commit("far", { "a.txt": lines(30, { 2: "theirs" }), "c.txt": lines(3, { 1: "theirs" }), "new.txt": "theirs\n" })
    const result = await repo.rebase(wide, from, far)
    if (result.ok) throw new Error("no conflict")
    expect(result.conflicts.sort((x, y) => (x.path < y.path ? -1 : 1))).toEqual([
      { path: "a.txt", why: "Both changes edit the same lines." },
      { path: "b.txt", why: "The file was removed in the meantime." },
      { path: "c.txt", why: "The file was changed in the meantime, and this change removes it." },
      { path: "new.txt", why: "Another change added the same file." },
    ])
  })

  test("never follows a rename into a file the change did not name", async () => {
    const b = make({ "a.txt": lines(30), "x.txt": "x\n" })
    const from = b.git("rev-parse", "HEAD")
    const patch = await patchOf(b, from, (t) => writeFiles(t, { "a.txt": lines(30, { 2: "mine" }) }))
    b.git("mv", "a.txt", "locked.txt")
    const result = await (await b.open()).rebase(patch, from, b.commit("rename"))
    expect(result).toEqual({ ok: false, conflicts: [{ path: "a.txt", why: "The file was removed in the meantime." }] })
  })

  test("never follows a renamed folder either", async () => {
    const b = make({ "src/a.txt": lines(30), "src/b.txt": lines(20), "x.txt": "x\n" })
    const from = b.git("rev-parse", "HEAD")
    const patch = await patchOf(b, from, (t) => writeFiles(t, { "src/new.txt": "mine\n" }))
    b.git("mv", "src", "locked")
    const result = await (await b.open()).rebase(patch, from, b.commit("rename"))
    if (!result.ok) throw new Error("conflict")
    expect(result.patch.files.map((file) => file.path)).toEqual(["src/new.txt"])
  })

  test("a program bit, a picture and a folder in the way", async () => {
    const b = make({ "run.sh": lines(20), "pic.bin": "a\0b", "x.txt": "x\n" })
    const from = b.git("rev-parse", "HEAD")
    const bit = await patchOf(b, from, (t) => chmodSync(join(t, "run.sh"), 0o755))
    const edited = await (await b.open()).rebase(bit, from, b.commit("edit", { "run.sh": lines(20, { 9: "theirs" }) }))
    if (!edited.ok) throw new Error("conflict")
    expect(edited.patch.text).toBe("diff --git a/run.sh b/run.sh\nold mode 100644\nnew mode 100755\n")

    const picture = await patchOf(b, from, (t) => writeFiles(t, { "pic.bin": "a\0mine" }))
    expect(await (await b.open()).rebase(picture, from, b.commit("picture", { "pic.bin": "a\0theirs" }))).toEqual({ ok: false, conflicts: [{ path: "pic.bin", why: "Both changes edit the same lines." }] })

    const inside = await patchOf(b, from, (t) => writeFiles(t, { "docs/a.txt": "mine\n" }))
    const blocked = await (await b.open()).rebase(inside, from, b.commit("file", { docs: "a file now\n" }))
    expect(blocked.ok).toBe(false)
  })

  test("a change that already landed becomes empty", async () => {
    const b = make({ "a.txt": "a\n" })
    const from = b.git("rev-parse", "HEAD")
    const patch = await patchOf(b, from, (t) => writeFileSync(join(t, "a.txt"), "b\n"))
    expect(await (await b.open()).rebase(patch, from, b.commit("same", { "a.txt": "b\n" }))).toEqual({ ok: true, patch: parsePatch("") })
  })

  test("a patch written over a link is refused even when its text looks ordinary", async () => {
    const b = make({ "a.txt": "a\n" })
    const id = Bun.spawnSync(["git", "hash-object", "-w", "--stdin"], { cwd: b.repo, stdin: Buffer.from("a.txt\n") }).stdout.toString().trim()
    b.git("update-index", "--add", "--cacheinfo", `120000,${id},link`)
    b.git("commit", "-qm", "link")
    const repo = await b.open()
    const apply = (text: string) => withScratch(repo.host, false, (git) => applyPatch(git, b.git("rev-parse", "HEAD"), parsePatch(text)))
    const body = "--- a/link\n+++ b/link\n@@ -1 +1 @@\n-a.txt\n+/etc/passwd\n"
    await expect(apply(`diff --git a/link b/link\nindex 1..2 100644\n${body}`)).rejects.toThrow("Git cannot read the change")
    // Without a mode the text does not show that it is a link. The resulting tree does.
    await expect(apply(`diff --git a/link b/link\nindex 1..2\n${body}`)).rejects.toThrow("would become a link")
    // Names a file and leaves it as it is.
    await expect(apply(file("a.txt", "@@ -1 +1 @@\n-a\n+a\n"))).rejects.toThrow("other files than it names")
  })
})
