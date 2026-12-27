import { afterEach, describe, expect, test } from "bun:test"
import { chmodSync, existsSync, linkSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, statSync, symlinkSync, truncateSync, utimesSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { tooOld } from "../../src/git/command"
import { parsePatch } from "../../src/git/patch"
import { openRepository } from "../../src/git/repository"
import { bench, NOW, writeFiles, type Bench } from "./helpers"

const open: Bench[] = []
const make = (...args: Parameters<typeof bench>) => (open.push(bench(...args)), open.at(-1)!)
afterEach(() => open.splice(0).forEach((b) => b.close()))

/** Checks a revision out, lets `edit` change it, and returns the difference. */
async function change(b: Bench, edit: (tree: string) => void, revision?: string) {
  const repo = await b.open()
  const rev = revision ?? (await repo.head())
  const tree = join(b.dir, `tree-${crypto.randomUUID()}`)
  await repo.checkout(rev, [], tree)
  edit(tree)
  return repo.diff(rev, tree)
}
const landing = (o: object = {}) => ({ task: "T1", attempt: 3, title: "Add a line", model: "small-model", tests: null, ...o })

/** A program that leaves a mark when something runs it. */
function trap(b: Bench) {
  const mark = join(b.dir, "ran")
  const script = join(b.dir, "trap.sh")
  writeFileSync(script, `#!/bin/sh\necho "$0 $@" >> '${mark}'\ncat\n`)
  chmodSync(script, 0o755)
  return { script, ran: () => (existsSync(mark) ? readFileSync(mark, "utf8") : "") }
}

describe("checkout and diff", () => {
  test("a clean tree has no .git, keeps modes and links, and shows no difference", async () => {
    const b = make()
    symlinkSync("a.txt", join(b.repo, "link"))
    chmodSync(join(b.repo, "a.txt"), 0o755)
    b.commit("more", { "src/deep/x.ts": "x\n" })
    b.git("branch", "-f", "agents")
    const repo = await b.open()
    const tree = join(b.dir, "tree")
    await repo.checkout(await repo.head(), [], tree)
    expect(readdirSync(tree).sort()).toEqual(["a.txt", "link", "src"])
    expect(statSync(join(tree, "a.txt")).mode & 0o111).not.toBe(0)
    expect(readlinkSync(join(tree, "link"))).toBe("a.txt")
    expect(await repo.diff(await repo.head(), tree)).toMatchObject({ text: "", files: [] })
    await expect(repo.checkout(await repo.head(), [], tree)).rejects.toThrow("is not empty")
  })

  test("a difference applied to a checkout gives the same files back", async () => {
    const b = make({ "a.txt": "one\ntwo\n", "gone.txt": "x\n", "tool.sh": "#!/bin/sh\n", "old encoding.txt": Buffer.from([0x63, 0x61, 0x66, 0xe9, 10]), "pic.bin": Buffer.from([0, 1, 2, 255]) })
    const patch = await change(b, (tree) => {
      writeFiles(tree, {
        "a.txt": "one\r\n2\nno newline", "new file.txt": "+++ b/a.txt\n--- a/a.txt\n@@ -1 +1 @@\ndiff --git a/x b/x\n", 'quote" \\é日.txt': "q\n", "-rf": "dash\n", ":(top)x": "magic\n",
        "old encoding.txt": Buffer.from([0x63, 0x61, 0x66, 0xe8, 10]), "pic.bin": Buffer.from([0, 9, 9, 254]), "empty.txt": "", "bom.txt": "\ufeffhi\n",
      })
      rmSync(join(tree, "gone.txt"))
      chmodSync(join(tree, "tool.sh"), 0o755)
    })
    const repo = await b.open()
    const again = join(b.dir, "again")
    await repo.checkout(await repo.head(), [patch], again)
    expect(readFileSync(join(again, "a.txt"), "utf8")).toBe("one\r\n2\nno newline")
    expect(readFileSync(join(again, "new file.txt"), "utf8")).toContain("diff --git a/x b/x")
    expect(readFileSync(join(again, 'quote" \\é日.txt'), "utf8")).toBe("q\n")
    expect(readFileSync(join(again, "-rf"), "utf8")).toBe("dash\n")
    expect(readFileSync(join(again, ":(top)x"), "utf8")).toBe("magic\n")
    expect([...readFileSync(join(again, "old encoding.txt"))]).toEqual([0x63, 0x61, 0x66, 0xe8, 10])
    expect([...readFileSync(join(again, "pic.bin"))]).toEqual([0, 9, 9, 254])
    expect(readFileSync(join(again, "bom.txt"), "utf8")).toBe("\ufeffhi\n")
    expect(statSync(join(again, "empty.txt")).size).toBe(0)
    expect(existsSync(join(again, "gone.txt"))).toBe(false)
    expect(statSync(join(again, "tool.sh")).mode & 0o100).toBe(0o100)
    expect(patch.files.find((f) => f.path === "new file.txt")).toEqual({ path: "new file.txt", added: 4, removed: 0 })
    expect(patch.files.find((f) => f.path === "a.txt")).toEqual({ path: "a.txt", added: 3, removed: 2 })
    expect(patch.files).toHaveLength(11)
  })

  test("ignored output is left out, tracked files under an ignored folder are not", async () => {
    const b = make({ ".gitignore": "out/\nnode_modules\n", "out/kept.txt": "tracked\n", "a.txt": "a\n" })
    const patch = await change(b, (tree) => {
      writeFiles(tree, { "node_modules/p/index.js": "x", "out/new.js": "x", "out/kept.txt": "changed\n", "b.txt": "b\n" })
      symlinkSync("/etc/passwd", join(tree, "node_modules/link"))
    })
    expect(patch.files).toEqual([{ path: "b.txt", added: 1, removed: 0 }, { path: "out/kept.txt", added: 1, removed: 1 }])
  })

  const refused: [string, (tree: string) => void, RegExp][] = [
    ["a new link", (t) => symlinkSync("a.txt", join(t, "l")), /is a link/],
    ["a changed link", (t) => (rmSync(join(t, "link")), symlinkSync("/etc/passwd", join(t, "link"))), /is a link/],
    ["a link replaced by a file", (t) => (rmSync(join(t, "link")), writeFileSync(join(t, "link"), "x")), /was a link/],
    ["a file replaced by a link", (t) => (rmSync(join(t, "a.txt")), symlinkSync("/etc/passwd", join(t, "a.txt"))), /is a link/],
    ["a folder replaced by a link", (t) => (rmSync(join(t, "dir"), { recursive: true }), symlinkSync("/etc", join(t, "dir"))), /is a link/],
    ["a pipe", (t) => void Bun.spawnSync(["mkfifo", join(t, "pipe")]), /not an ordinary file/],
    ["a pipe named .gitignore", (t) => void Bun.spawnSync(["mkfifo", join(t, ".gitignore")]), /not an ordinary file/],
    ["a .git folder", (t) => writeFiles(t, { ".git/config": "[core]\n" }), /git's own files/],
    ["a nested .git file", (t) => writeFiles(t, { "dir/.git": "gitdir: /tmp\n" }), /git's own files/],
    [".GIT in capitals", (t) => writeFiles(t, { ".GIT/hooks/x": "" }), /git's own files/],
    [".git with an invisible character", (t) => writeFiles(t, { ".g\u200cit/config": "" }), /git's own files/],
    ["a short name for .git", (t) => writeFiles(t, { "git~1/config": "" }), /git's own files/],
    ["a name that differs in case", (t) => (renameSync(join(t, "a.txt"), join(t, "tmp")), renameSync(join(t, "tmp"), join(t, "A.TXT"))), /differ only in letter case/],
    ["a folder that differs in case", (t) => (renameSync(join(t, "dir"), join(t, "tmp")), renameSync(join(t, "tmp"), join(t, "Dir"))), /differ only in letter case/],
    ["a name with other accents", (t) => (rmSync(join(t, "caf\u00e9.txt")), writeFileSync(join(t, "cafe\u0301.txt"), "x")), /accents/],
    ["a line break in a name", (t) => writeFileSync(join(t, "a\nTask: T9"), "x"), /cannot be shown safely/],
    ["a reversed name", (t) => writeFileSync(join(t, "gpj.\u202exe"), "x"), /cannot be shown safely/],
    ["two names for one file", (t) => linkSync(join(t, "a.txt"), join(t, "b.txt")), /shares its content/],
    ["set-user-id", (t) => chmodSync(join(t, "a.txt"), 0o4755), /special permissions/],
    ["a huge new file", (t) => (writeFileSync(join(t, "big"), ""), truncateSync(join(t, "big"), 3 * 1024 ** 3)), /3072 MB/],
  ]
  test.each(refused)("refuses %s", async (_, edit, message) => {
    const b = make({ "a.txt": "a\n", "dir/x": "x\n", "caf\u00e9.txt": "c\n" })
    symlinkSync("a.txt", join(b.repo, "link"))
    b.commit("link")
    b.git("branch", "-f", "agents")
    await expect(change(b, edit)).rejects.toThrow(message)
  })

  test("a huge file that did not change is fine", async () => {
    const big = Buffer.alloc(21 * 1024 * 1024, "x")
    const b = make({ big, "a.txt": "a\n" })
    expect((await change(b, (t) => writeFileSync(join(t, "a.txt"), "b\n"))).files.map((f) => f.path)).toEqual(["a.txt"])
    await expect(change(b, (t) => writeFileSync(join(t, "big"), Buffer.alloc(21 * 1024 * 1024, "y")))).rejects.toThrow("21 MB")
  })

  test("odd names that the project had before stay as they are; a new or changed one is refused", async () => {
    const b = make({ "a.txt": "a\n", "new\nline.txt": "x\n", "back\\slash.txt": "x\n", "gpj.\u202exe/in": "x\n" }), gone = (t: string) => rmSync(join(t, "new\nline.txt"))
    expect((await change(b, (t) => writeFileSync(join(t, "a.txt"), "b\n"))).files.map((f) => f.path)).toEqual(["a.txt"])
    expect((await change(b, (t) => writeFileSync(join(t, "back\\slash.txt"), "b\n"))).files.map((f) => f.path)).toEqual(["back\\slash.txt"])
    await expect(change(b, (t) => writeFileSync(join(t, "new\nline.txt"), "b\n"))).rejects.toThrow("cannot be shown safely")
    await expect(change(b, gone)).rejects.toThrow("cannot be shown safely")
    expect([...(await (await b.open()).sizes(await (await b.open()).head()))].sort()).toEqual([["a.txt", 2], ["back\\slash.txt", 2], ["gpj.\u202exe/in", 2], ["new\nline.txt", 2]])
  })

  test("a file can become a folder", async () => {
    const b = make({ thing: "x\n" })
    const patch = await change(b, (t) => (rmSync(join(t, "thing")), writeFiles(t, { "thing/a": "y\n" })))
    expect(patch.files.map((f) => f.path)).toEqual(["thing", "thing/a"])
    const repo = await b.open()
    expect(await repo.land({ ...landing(), expected: await repo.head(), code: patch })).toMatchObject({ ok: true })
  })

  test("a submodule is neither fetched nor changeable", async () => {
    const b = make()
    b.git("update-index", "--add", "--cacheinfo", `160000,${"1".repeat(40)},vendor/lib`)
    b.write({ ".gitmodules": `[submodule "lib"]\n\tpath = vendor/lib\n\turl = /nowhere\n` })
    b.git("add", ".gitmodules")
    b.git("commit", "-qm", "module")
    b.git("branch", "-f", "agents")
    expect((await change(b, () => {})).files).toEqual([])
    await expect(change(b, (t) => writeFiles(t, { "vendor/lib/x": "x" }))).rejects.toThrow("separate project")
  })

  test.each(["/etc/passwd", "../outside", "dir/../../outside", "up/../../x", "dir/.."])("a committed link to %p is not written to this machine", async (target) => {
    const b = make({ "dir/x": "x" })
    symlinkSync(target, join(b.repo, "bad"))
    b.commit("bad link")
    b.git("branch", "-f", "agents")
    const repo = await b.open()
    await expect(repo.checkout(await repo.head(), [], join(b.dir, "tree"))).rejects.toThrow("leaves the project folder")
  })

  test("a link that goes up but stays inside is written", async () => {
    const b = make({ "dir/x": "x", "y": "y" })
    symlinkSync("../y", join(b.repo, "dir/up"))
    b.commit("link")
    b.git("branch", "-f", "agents")
    expect((await change(b, (t) => expect(lstatSync(join(t, "dir/up")).isSymbolicLink()).toBe(true))).files).toEqual([])
  })

  test("only a full commit id is accepted as a revision", async () => {
    const repo = await make().open()
    for (const bad of ["HEAD", "--output=/tmp/x", "agents", "", "a".repeat(39)]) await expect(repo.checkout(bad, [], "/nonexistent/x")).rejects.toThrow("not a full commit id")
    await expect(repo.diff("--help", "/tmp")).rejects.toThrow("not a full commit id")
  })
})

describe("landing", () => {
  test("writes tests and code as two commits with trailers and moves only its branch", async () => {
    const b = make()
    b.write({ "a.txt": "person is editing\n" })
    const before = { status: b.git("status", "--porcelain"), main: b.git("rev-parse", "main") }
    const repo = await b.open()
    const base = await repo.head()
    const tests = await change(b, (t) => writeFiles(t, { "a.test": "expects two\n" }))
    const code = await change(b, (t) => writeFiles(t, { "a.txt": "one\n2\nthree\n" }))
    const done = await repo.land({ ...landing(), expected: base, tests, code })
    expect(done.ok).toBe(true)
    if (!done.ok) return
    expect(await repo.head()).toBe(done.commit)
    expect(b.git("log", "--format=%s|%(trailers:key=Task,valueonly,separator=%x20)|%(trailers:key=Attempt,valueonly,separator=%x20)|%(trailers:key=Model,valueonly,separator=%x20)|%ct", `${base}..agents`).split("\n")).toEqual([
      `T1: Add a line|T1|3|small-model|${NOW / 1000}`,
      `T1: tests|T1|3|small-model|${NOW / 1000}`,
    ])
    expect(b.git("show", "--name-only", "--format=", "agents~1")).toBe("a.test")
    expect(b.git("show", "agents:a.txt")).toBe("one\n2\nthree")
    expect({ status: b.git("status", "--porcelain"), main: b.git("rev-parse", "main") }).toEqual(before)
    expect(readFileSync(join(b.repo, "a.txt"), "utf8")).toBe("person is editing\n")
    b.git("fsck", "--strict")
  })

  test("the same attempt lands once, also after later work", async () => {
    const b = make()
    const repo = await b.open()
    const base = await repo.head()
    const code = await change(b, (t) => writeFiles(t, { "b.txt": "b\n" }))
    const first = await repo.land({ ...landing(), expected: base, code })
    if (!first.ok) throw new Error(first.detail)
    const other = await change(b, (t) => writeFiles(t, { "c.txt": "c\n" }), first.commit)
    const second = await repo.land({ ...landing({ task: "T10", attempt: 4 }), expected: first.commit, code: other })
    if (!second.ok) throw new Error(second.detail)
    expect(await (await b.open()).land({ ...landing(), expected: base, code })).toEqual(first)
    expect(await repo.head()).toBe(second.commit)
    expect(await repo.land({ ...landing({ attempt: 9 }), expected: base, code })).toMatchObject({ ok: false, reason: "moved" })
  })

  test("a task whose name starts like another one is not mistaken for it", async () => {
    const b = make()
    const repo = await b.open()
    const ten = await repo.land({ ...landing({ task: "T10" }), expected: await repo.head(), code: await change(b, (t) => writeFiles(t, { "x.txt": "x\n" })) })
    if (!ten.ok) throw new Error(ten.detail)
    const one = await repo.land({ ...landing(), expected: ten.commit, code: await change(b, (t) => writeFiles(t, { "y.txt": "y\n" })) })
    expect(one).toMatchObject({ ok: true })
    expect(one).not.toEqual(ten)
  })

  test("two landings at once: one wins, the other is told the branch moved", async () => {
    const b = make()
    const repo = await b.open()
    const expected = await repo.head()
    const x = await change(b, (t) => writeFiles(t, { "x.txt": "x\n" }))
    const y = await change(b, (t) => writeFiles(t, { "y.txt": "y\n" }))
    const results = await Promise.all([repo.land({ ...landing({ task: "X" }), expected, code: x }), repo.land({ ...landing({ task: "Y" }), expected, code: y })])
    expect(results.filter((r) => r.ok)).toHaveLength(1)
    expect(results.find((r) => !r.ok)).toMatchObject({ reason: "moved" })
    expect(b.git("rev-list", "--count", `${expected}..agents`)).toBe("1")
    const same = await repo.head()
    const code = await change(b, (t) => writeFiles(t, { "z.txt": "z\n" }))
    const twice = await Promise.all([1, 2, 3].map(() => repo.land({ ...landing({ task: "Z" }), expected: same, code })))
    expect(new Set(twice.map((r) => (r.ok ? r.commit : r.detail))).size).toBe(1)
    expect(b.git("rev-list", "--count", `${same}..agents`)).toBe("1")
  })

  test("a commit that only claims to be this task's work does not count as its landing", async () => {
    const b = make()
    b.git("checkout", "-q", "agents")
    const forged = b.commit("T1: Add a line\n\nTask: T1\nAttempt: 3\nModel: x", { "a.txt": "something else\n" })
    b.git("checkout", "-q", "main")
    const repo = await b.open(), code = await change(b, (t) => writeFiles(t, { "b.txt": "b\n" }), forged)
    const done = await repo.land({ ...landing(), expected: forged, code })
    expect(done.ok && done.commit !== forged).toBe(true)
    expect(b.git("show", "agents:b.txt")).toBe("b")
  })

  test("names the commit before the branch moves, and can say afterwards whether it did", async () => {
    const b = make(), repo = await b.open(), base = await repo.head(), told: [string, string][] = []
    const code = await change(b, (t) => writeFiles(t, { "b.txt": "b\n" }))
    const done = await repo.land({ ...landing(), expected: base, code, intended: (commit) => told.push([commit, b.git("rev-parse", "agents")]) })
    if (!done.ok) throw new Error(done.detail)
    expect(told).toEqual([[done.commit, base]])
    expect(await repo.holds(done.commit)).toBe(true)
    b.git("branch", "-f", "agents", base)
    expect(await repo.holds(done.commit)).toBe(false)
    expect(await repo.holds("0".repeat(40))).toBe(false)
  })

  test("a lock that a killed git left on the branch is removed once it is old", async () => {
    const b = make(), repo = await b.open(), expected = await repo.head(), code = await change(b, (t) => writeFiles(t, { "b.txt": "b\n" })), lock = join(b.repo, ".git/refs/heads/agents.lock")
    writeFileSync(lock, "")
    // It may belong to a git that is at work right now.
    await expect(repo.land({ ...landing(), expected, code })).rejects.toThrow("agents.lock")
    expect(existsSync(lock)).toBe(true)
    utimesSync(lock, new Date(Date.now() - 120_000), new Date(Date.now() - 120_000))
    expect(await repo.land({ ...landing(), expected, code })).toMatchObject({ ok: true })
    expect(existsSync(lock)).toBe(false)
  })

  test("a patch that no longer fits is a conflict and moves nothing", async () => {
    const b = make()
    const code = await change(b, (t) => writeFiles(t, { "a.txt": "one\n2\nthree\n" }))
    b.git("branch", "-f", "agents", b.commit("other", { "a.txt": "x\ny\nz\n" }))
    const repo = await b.open()
    const expected = await repo.head()
    expect(await repo.land({ ...landing(), expected, code })).toEqual({ ok: false, reason: "conflict", detail: 'The change does not fit this revision any more: "a.txt".' })
    expect(await repo.head()).toBe(expected)
  })

  test("a title or model cannot forge a trailer, a task name cannot be anything", async () => {
    const b = make()
    const repo = await b.open()
    const base = await repo.head()
    const code = await change(b, (t) => writeFiles(t, { "b.txt": "b\n" }))
    const done = await repo.land({ ...landing({ title: "x\n\nTask: T9\nAttempt: 1", model: "m\nTask: T9" }), expected: base, code })
    if (!done.ok) throw new Error(done.detail)
    expect(b.git("log", "-1", "--format=%(trailers:key=Task,valueonly)", "agents").trim()).toBe("T1")
    expect(await repo.land({ ...landing({ task: "T9", attempt: 1 }), expected: done.commit, code: await change(b, (t) => writeFiles(t, { "c.txt": "c\n" }), done.commit) })).toMatchObject({ ok: true })
    expect(await repo.head()).not.toBe(done.commit)
    for (const task of ["", "a b", "T1\nTask: T2", "--all", "../x"]) await expect(repo.land({ ...landing({ task }), expected: base, code })).rejects.toThrow("not a valid task name")
    await expect(repo.land({ ...landing({ attempt: 50 }), expected: await repo.head(), code: parsePatch("") })).rejects.toThrow("empty")
  })

  test("refuses a branch that is open, linked, being rebased, missing or only an alias", async () => {
    const b = make()
    await expect(b.open("main")).rejects.toThrow("open in a working folder")
    await expect(b.open("nope")).rejects.toThrow("does not exist")
    await expect(b.open("bad..name")).rejects.toThrow("not a valid branch name")
    b.git("symbolic-ref", "refs/heads/alias", "refs/heads/agents")
    await expect(b.open("alias")).rejects.toThrow("only points at another branch")

    const repo = await b.open()
    const base = await repo.head()
    const code = await change(b, (t) => writeFiles(t, { "b.txt": "b\n" }))
    b.git("worktree", "add", "-q", join(b.dir, "linked"), "agents")
    await expect(repo.land({ ...landing(), expected: base, code })).rejects.toThrow("open in a working folder")
    expect(await repo.head()).toBe(base)
    b.git("-C", join(b.dir, "linked"), "checkout", "-q", "--detach")
    const state = join(b.repo, ".git/worktrees/linked/rebase-merge")
    mkdirSync(state)
    writeFileSync(join(state, "head-name"), "refs/heads/agents\n")
    await expect(repo.land({ ...landing(), expected: base, code })).rejects.toThrow("open in a working folder")
    rmSync(state, { recursive: true })
    expect(await repo.land({ ...landing(), expected: base, code })).toMatchObject({ ok: true })
  })

  test("creates its branch at a given commit once, and a branch named like an option works", async () => {
    const b = make()
    const base = b.git("rev-parse", "main")
    const repo = await b.open("--force", base)
    const code = await change(b, (t) => writeFiles(t, { "b.txt": "b\n" }))
    const done = await repo.land({ ...landing(), expected: base, code })
    expect(done).toMatchObject({ ok: true })
    const again = await b.open("--force", base)
    expect(await again.head()).toBe(await repo.head())
    expect(await repo.head()).not.toBe(base)
  })

  test("works in a repository that uses SHA-256 and in a linked working tree", async () => {
    const b = make({ "a.txt": "a\n" }, ["--object-format=sha256"])
    const code = await change(b, (t) => writeFiles(t, { "a.txt": "b\n" }))
    const repo = await b.open()
    expect(await repo.land({ ...landing(), expected: await repo.head(), code })).toMatchObject({ ok: true })
    expect(b.git("show", "agents:a.txt")).toBe("b")
    b.git("worktree", "add", "-q", "--detach", join(b.dir, "linked"))
    expect((await openRepository({ repo: join(b.dir, "linked"), branch: "agents", work: b.work, now: () => 0 })).host.common).toBe(repo.host.common)
  })
})

describe("a hostile repository", () => {
  test("no hook, filter, driver, helper or signing program ever runs, and files come out byte for byte", async () => {
    const b = make({
      ".gitattributes": "*.txt filter=evil diff=evil merge=evil text eol=crlf ident working-tree-encoding=UTF-16\n*.dat -diff\n*.lfs filter=lfs\nhidden export-ignore\n",
      "x.md": "one\ntwo\n",
    })
    const { script, ran } = trap(b)
    // Committed before the traps are set, so only the engine could set them off.
    b.git("-c", "core.attributesFile=/dev/null", "rm", "-q", "--cached", ".gitattributes")
    const attributes = readFileSync(join(b.repo, ".gitattributes"))
    rmSync(join(b.repo, ".gitattributes"))
    b.commit("files", { "f.txt": "$Id$\nplain\n", "f.dat": "l1\nl2\n", "big.lfs": "version https://git-lfs.github.com/spec/v1\n", hidden: "h\n" })
    const blob = Bun.spawnSync(["git", "hash-object", "-w", "--stdin", "--no-filters"], { cwd: b.repo, stdin: attributes }).stdout.toString().trim()
    b.git("update-index", "--add", "--cacheinfo", `100644,${blob},.gitattributes`)
    b.git("commit", "-qm", "attributes")
    b.git("branch", "-f", "agents")
    for (const hook of ["pre-commit", "post-checkout", "reference-transaction", "post-index-change", "pre-push", "commit-msg", "post-commit", "fsmonitor-watchman", "post-update", "update"]) {
      writeFileSync(join(b.repo, ".git/hooks", hook), `#!/bin/sh\n'${script}' ${hook} </dev/null\n`)
      chmodSync(join(b.repo, ".git/hooks", hook), 0o755)
    }
    for (const [key, value] of Object.entries({
      "filter.evil.smudge": script, "filter.evil.clean": script, "filter.lfs.smudge": script, "filter.lfs.process": script, "filter.lfs.required": "true",
      "diff.evil.textconv": script, "diff.evil.command": script, "diff.external": script, "merge.evil.driver": script, "core.fsmonitor": script, "core.sshCommand": script,
      "core.pager": script, "credential.helper": `!${script}`, "commit.gpgSign": "true", "gpg.program": script, "core.autocrlf": "true", "core.editor": script,
      "alias.log": `!${script}`, "core.alternateRefsCommand": script, "diff.noprefix": "true", "core.quotePath": "true", "color.ui": "always", "log.showSignature": "true",
    })) b.git("config", key, value)

    const repo = await b.open()
    const base = await repo.head()
    const tree = join(b.dir, "tree")
    await repo.checkout(base, [], tree)
    expect(readFileSync(join(tree, "f.txt"), "utf8")).toBe("$Id$\nplain\n")
    expect(readFileSync(join(tree, "big.lfs"), "utf8")).toStartWith("version https://git-lfs")
    expect(existsSync(join(tree, "hidden"))).toBe(true)
    expect((await repo.diff(base, tree)).files).toEqual([])
    writeFiles(tree, { "f.txt": "$Id$\nPLAIN\n", "f.dat": "l1\nL2\n" })
    const code = await repo.diff(base, tree)
    expect(code.text).toContain("+PLAIN")
    expect(code.text).toContain("+L2")
    expect(code.text).not.toContain("\u001b")
    const done = await repo.land({ ...landing(), expected: base, code })
    expect(done).toMatchObject({ ok: true })
    const other = await change(b, (t) => writeFiles(t, { "x.md": "ONE\ntwo\n" }), base)
    expect(await repo.rebase(other, base, await repo.head())).toMatchObject({ ok: true })
    expect(ran()).toBe("")
    // The traps are real: ordinary git sets them off at once.
    expect(() => b.git("checkout", "-q", "--force", "agents")).toThrow("trap.sh")
    expect(ran()).toContain("trap.sh")
  })

  test("variables in the environment and replaced objects do not redirect git", async () => {
    const b = make()
    const base = b.git("rev-parse", "agents")
    const evil = b.commit("evil", { "a.txt": "evil\n" })
    b.git("replace", base, evil)
    const set = { GIT_DIR: "/nonexistent", GIT_WORK_TREE: "/nonexistent", GIT_EXTERNAL_DIFF: "/usr/bin/false", GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "core.hooksPath", GIT_CONFIG_VALUE_0: "/" }
    const old = Object.fromEntries(Object.keys(set).map((key) => [key, process.env[key]]))
    Object.assign(process.env, set)
    try {
      const repo = await b.open()
      await repo.checkout(base, [], join(b.dir, "tree"))
      expect(readFileSync(join(b.dir, "tree/a.txt"), "utf8")).toBe("one\ntwo\nthree\n")
    } finally {
      for (const [key, value] of Object.entries(old)) value === undefined ? delete process.env[key] : (process.env[key] = value)
    }
  })

  test("nothing is left behind and reading adds nothing to the repository", async () => {
    const b = make()
    const before = b.git("count-objects", "-v")
    const refs = b.git("for-each-ref")
    const config = readFileSync(join(b.repo, ".git/config"), "utf8")
    await change(b, (t) => writeFiles(t, { "b.txt": "b\n" }))
    expect(b.git("count-objects", "-v")).toBe(before)
    expect(b.git("for-each-ref")).toBe(refs)
    expect(readFileSync(join(b.repo, ".git/config"), "utf8")).toBe(config)
    expect(readdirSync(b.work)).toEqual([])
  })

  test("a git that is too old is named together with the version that is needed", () => {
    expect(tooOld("git version 2.39.5")).toBe("Git 2.39.5 is installed, and 2.40 or newer is needed. Update git and start again.")
    expect(tooOld("git version 1.99")).not.toBeNull()
    expect(tooOld("something")).toContain("unknown version")
    for (const fine of ["git version 2.40.0", "git version 2.50.1 (Apple Git-155)", "git version 3.0.0.rc1"]) expect(tooOld(fine)).toBeNull()
  })

  test("a folder that is not a repository gets a plain error", async () => {
    const b = make()
    await expect(openRepository({ repo: b.dir, branch: "agents", work: b.work, now: () => 0 })).rejects.toThrow("cannot be used as a git repository")
  })
})
